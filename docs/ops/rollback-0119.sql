-- Rollback of 0119 (one phone, one customer). Code first, then this, with psql -v ON_ERROR_STOP=1.
-- Undone joins are NOT re-linked by this rollback: they join again at the next booking, sign-in, or phone change under the old guard.
-- phone_conflict rows in customer_phone_history are remapped to 'sync' before restoring the reason check constraint.
begin;

drop trigger if exists customers_c_phone_owner on public.customers;
drop function if exists public.check_customer_phone_owner();
drop index if exists public.customers_shop_phone_key;
drop function if exists public.duplicate_active_phones();

-- Restore 0118 guard_customer_account_fields (0119 added zenc.direct_write).
create or replace function public.guard_customer_account_fields()
returns trigger
language plpgsql
set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.confirmed_at := null;
    new.avatar_path := null;

    return new;
  end if;

  new.confirmed_at := old.confirmed_at;
  new.avatar_path := old.avatar_path;
  if old.user_id is null or old.confirmed_at is null then
    return new;
  end if;
  -- The form sends every field on each save: the same value written another way is not a change, and the stored one stays.
  if lower(btrim(new.full_name)) <> lower(btrim(old.full_name))
    or lower(coalesce(btrim(new.email), '')) <> lower(coalesce(old.email, ''))
    or not public.same_phone(new.phone, old.phone) then
    raise exception using errcode = 'P0067', message = 'ACCOUNT_OWNED';
  end if;
  new.full_name := old.full_name;
  new.email := old.email;
  new.phone := old.phone;

  return new;
end;
$function$;

-- Recreate names_share (dropped by 0119).
create or replace function public.names_share(p_typed text, p_account text) returns boolean
language sql stable set search_path to '' as $$
  select exists (select 1 from unnest(public.name_words(p_typed)) a, unnest(public.name_words(p_account)) b
    where a = b or (length(a) >= 3 and starts_with(b, a)) or (length(b) >= 3 and starts_with(a, b)));
$$;
revoke all on function public.names_share(text, text) from public, anon, authenticated;

-- Restore 0118 link_record.
create or replace function public.link_record(p_customer uuid, p_user uuid, p_by text, p_checked boolean default false)
returns uuid
language plpgsql
security definer
set search_path to ''
as $function$
declare rec public.customers%rowtype; mine public.customers%rowtype; shop uuid; proven boolean := false;
begin
  select shop_id into shop from public.customers where id = p_customer;
  if shop is null then return p_customer; end if;
  perform pg_advisory_xact_lock(hashtextextended('link:' || shop || ':' || p_user, 0));
  select * into rec from public.customers where id = p_customer for update;
  if not found then return coalesce((select c.id from public.customers c where c.shop_id = shop and c.user_id = p_user), p_customer); end if;
  if rec.user_id is not null or not rec.active or rec.anonymized_at is not null then return p_customer; end if;
  if exists (select 1 from public.customer_links l where l.shop_id = shop and l.ended_reason = 'refused'
      and (l.user_id = p_user or (p_by = 'phone' and l.customer_id = rec.id and public.same_phone(l.typed_phone, rec.phone)))) then
    return p_customer;
  end if;

  if p_by = 'phone' and not p_checked and not public.names_share(rec.full_name, (select concat_ws(' ', p.full_name, p.nickname) from public.profiles p where p.user_id = p_user)) then
    return p_customer;
  end if;

  select * into mine from public.customers where shop_id = shop and user_id = p_user for update;
  if mine.id is not null then
    proven := exists (select 1 from public.appointments a where a.customer_id = mine.id and a.status = 'completed' and public.booked_by_account(a.id));
    if p_by = 'phone' and not p_checked and not proven and not public.link_restricted(mine.id) then return p_customer; end if;
  end if;

  if p_by = 'phone' then
    update public.appointments set hidden_from_customer = true
    where customer_id = rec.id and (status in ('cancelled', 'completed', 'no_show') or ends_at < clock_timestamp());
    update public.customer_packages p set hidden_from_customer = true
    where p.customer_id = rec.id and (p.status in ('completed', 'ended', 'expired') or (p.status = 'active'
      and (select coalesce(sum(i.quantity), 0) from public.customer_package_items i where i.customer_package_id = p.id)
        <= (select count(*) from public.appointments a join public.customer_package_items i on i.id = a.customer_package_item_id
            where i.customer_package_id = p.id and a.status in ('scheduled', 'confirmed', 'completed'))));
  end if;

  insert into public.customer_links (shop_id, customer_id, user_id, matched_by, checked, typed_name, typed_phone, typed_email, confirmed_at)
  values (shop, coalesce(mine.id, rec.id), p_user, p_by, p_checked, rec.full_name, rec.phone, rec.email, case when proven then clock_timestamp() end);

  if mine.id is null then
    update public.customers set user_id = p_user, updated_at = clock_timestamp() where id = rec.id;

    return rec.id;
  end if;
  perform public.merge_customers(mine.id, rec.id);

  return mine.id;
end;
$function$;

-- Restore 0118 undo_mismatched_joins.
create or replace function public.undo_mismatched_joins() returns integer
language plpgsql security definer set search_path to '' as $$
declare rec record; own uuid; undone integer := 0;
begin
  for rec in
    select c.id, c.shop_id, c.user_id from public.customers c
    where c.user_id is not null and public.link_restricted(c.id) and c.confirmed_at is null and exists (
      select 1 from public.customer_links l join public.profiles p on p.user_id = l.user_id
      where l.customer_id = c.id and l.ended_at is null and l.matched_by = 'phone' and not l.checked
        and not public.names_share(l.typed_name, concat_ws(' ', p.full_name, p.nickname)))
    for update of c
  loop
    update public.customer_links set ended_at = clock_timestamp(), ended_reason = 'name_mismatch' where customer_id = rec.id and ended_at is null;
    update public.customers set user_id = null where id = rec.id;
    update public.appointments set hidden_from_customer = false where customer_id = rec.id;
    update public.customer_packages set hidden_from_customer = false where customer_id = rec.id;
    if public.has_own_activity(rec.id, rec.user_id) then
      insert into public.customers (shop_id, user_id, full_name) values (rec.shop_id, rec.user_id, public.partial_name(rec.user_id)) returning id into own;
      perform public.move_own_items(rec.id, own, rec.user_id);
    end if;
    perform public.drop_notices(rec.user_id, array(select a.id from public.appointments a where a.customer_id = rec.id), array(select p.id from public.customer_packages p where p.customer_id = rec.id));
    undone := undone + 1;
  end loop;

  return undone;
end;
$$;

drop function if exists public.first_names_match(text, text, text);

-- Restore 0118 pick_zenc_match.
create or replace function public.pick_zenc_match(p_shop uuid, p_term text) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare
  me record;
  mail text := case when position('@' in coalesce(p_term, '')) > 0 then lower(btrim(p_term)) end;
  number text := case when coalesce(p_term, '') !~ '[[:alpha:]@]' then public.normalize_br_phone(p_term) end;
  account uuid;
  rec public.customers%rowtype;
begin
  select * into me from public.staff_scope(p_shop);
  if not exists (select 1 from public.zenc_lookups l where l.shop_id = me.shop and l.actor = auth.uid() and l.found
      and l.term_hash = public.contact_hash(coalesce(mail, number)) and l.at > clock_timestamp() - interval '1 hour') then
    raise exception using errcode = 'P0070', message = 'LOOKUP_REQUIRED';
  end if;
  account := public.account_by_contact(number, mail);
  if account is null then
    raise exception using errcode = 'P0070', message = 'LOOKUP_REQUIRED';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('link:' || me.shop || ':' || account, 0));
  select * into rec from public.customers c
  where c.shop_id = me.shop and c.active and c.anonymized_at is null and (c.user_id = account or lower(c.email) = mail or public.normalize_br_phone(c.phone) = number)
  order by (c.user_id = account) desc nulls last, c.updated_at desc limit 1;
  if rec.id is null then
    insert into public.customers (shop_id, full_name, email, phone, created_by_professional_id)
    values (me.shop, public.partial_name(account), mail, number, me.professional) returning * into rec;
  end if;
  if rec.user_id is null then
    perform public.show_name(rec.id, account);
  end if;

  return jsonb_build_object('id', rec.id, 'name', rec.full_name);
end;
$$;

-- Restore 0118 find_or_create_customer_internal.
create or replace function public.find_or_create_customer_internal(target_shop uuid, target_name text, target_email text, target_phone text, by_professional uuid)
returns table(id uuid, full_name text, has_account boolean)
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  clean_name text := nullif(btrim(target_name), '');
  clean_email text := lower(nullif(btrim(target_email), ''));
  clean_phone text := coalesce(public.normalize_br_phone(target_phone), nullif(regexp_replace(coalesce(target_phone, ''), '\D', '', 'g'), ''));
  account_id uuid;
  found_row public.customers;
begin
  if clean_name is null then
    raise exception using errcode = 'P0024', message = 'CUSTOMER_NAME_REQUIRED';
  end if;
  if clean_email is not null and clean_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception using errcode = 'P0025', message = 'CUSTOMER_EMAIL_INVALID';
  end if;

  if clean_email is not null then
    select * into found_row from public.customers c where c.shop_id = target_shop and lower(c.email) = clean_email;
    if found then
      if not found_row.active then
        raise exception using errcode = 'P0007', message = 'CUSTOMER_UNAVAILABLE';
      end if;
      return query select found_row.id, found_row.full_name, found_row.user_id is not null;
      return;
    end if;

    select u.id into account_id
    from auth.users u
    join public.profiles p on p.user_id = u.id and p.role = 'customer'
    where lower(u.email) = clean_email and u.email_confirmed_at is not null;

    if not public.count_lookup(target_shop, clean_email, account_id is not null) then
      account_id := null;
    end if;

    if account_id is not null then
      select * into found_row from public.customers c where c.shop_id = target_shop and c.user_id = account_id;
      if found then
        if not found_row.active then
          raise exception using errcode = 'P0007', message = 'CUSTOMER_UNAVAILABLE';
        end if;
        return query select found_row.id, found_row.full_name, found_row.user_id is not null;
        return;
      end if;
    end if;
  end if;

  begin
    insert into public.customers (shop_id, user_id, full_name, email, phone, created_by_professional_id)
    values (target_shop, null, clean_name, clean_email, clean_phone, by_professional)
    returning * into found_row;
  exception when unique_violation then
    select * into found_row from public.customers c where c.shop_id = target_shop and lower(c.email) = clean_email;
    if not found then
      raise;
    end if;
  end;

  if account_id is not null and found_row.user_id is null then
    begin
      perform public.link_record(found_row.id, account_id, 'email');
      select * into found_row from public.customers c where c.id = found_row.id;
    exception when others then
      raise warning 'customer link skipped: %', sqlerrm;
    end;
  end if;

  return query select found_row.id, found_row.full_name, found_row.user_id is not null;
end;
$function$;

-- Restore 0118 copy_account_to_confirmed_customer.
create or replace function public.copy_account_to_confirmed_customer()
returns trigger
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  account public.profiles%rowtype;
  offered text := public.normalize_br_phone(new.phone);
begin
  if new.user_id is null then
    new.confirmed_at := null;
    new.avatar_path := null;

    return new;
  end if;
  if new.confirmed_at is null then
    new.avatar_path := null;

    return new;
  end if;
  if tg_op = 'UPDATE' and old.confirmed_at is not null then
    return new;
  end if;

  select * into account from public.profiles where user_id = new.user_id;
  if account.phone is null and offered is not null then
    begin
      update public.profiles set phone = offered where user_id = new.user_id;
      account.phone := offered;
    exception when unique_violation then
      null;
    end;
  end if;

  if tg_op = 'UPDATE' then
    insert into public.customer_phone_history (customer_id, user_id, field, old_value, reason)
    select new.id, new.user_id, v.field, v.old_value, 'confirmed'
    from (values ('full_name', old.full_name, nullif(btrim(account.full_name), '')), ('phone', old.phone, account.phone)) as v(field, old_value, new_value)
    where v.old_value is not null and v.new_value is not null and v.old_value is distinct from v.new_value;
  end if;
  new.full_name := coalesce(nullif(btrim(account.full_name), ''), new.full_name);
  new.phone := coalesce(account.phone, new.phone);
  new.avatar_path := account.avatar_path;

  return new;
end;
$function$;

-- Restore 0118 sync_account_to_customers.
create or replace function public.sync_account_to_customers()
returns trigger
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
begin
  insert into public.customer_phone_history (customer_id, user_id, field, old_value, reason)
  select c.id, c.user_id, v.field, v.old_value, 'sync'
  from public.customers c
  cross join lateral (values ('phone', c.phone, new.phone, new.phone is distinct from old.phone), ('full_name', c.full_name, btrim(new.full_name), new.full_name is distinct from old.full_name and nullif(btrim(new.full_name), '') is not null)) as v(field, old_value, new_value, changed)
  where c.user_id = new.user_id and c.confirmed_at is not null and v.changed and v.old_value is not null and v.old_value is distinct from v.new_value;

  if new.phone is distinct from old.phone then
    update public.customers set phone = new.phone, updated_at = clock_timestamp()
    where user_id = new.user_id and confirmed_at is not null and phone is distinct from new.phone;
  end if;
  if new.full_name is distinct from old.full_name and nullif(btrim(new.full_name), '') is not null then
    update public.customers set full_name = btrim(new.full_name), updated_at = clock_timestamp()
    where user_id = new.user_id and confirmed_at is not null and full_name is distinct from btrim(new.full_name);
  end if;

  if new.avatar_path is distinct from old.avatar_path then
    update public.customers set avatar_path = new.avatar_path
    where user_id = new.user_id and confirmed_at is not null and avatar_path is distinct from new.avatar_path;
  end if;

  return null;
end;
$function$;

-- Restore 0117 merge_customers.
create or replace function public.merge_customers(keep uuid, stale uuid)
returns void
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare kept public.customers%rowtype; gone public.customers%rowtype;
begin
  select * into kept from public.customers where id = keep for update;
  select * into gone from public.customers where id = stale for update;

  insert into public.customer_phone_history (customer_id, user_id, field, old_value, reason)
  select keep, kept.user_id, v.field, v.old_value, 'merge'
  from (values ('full_name', gone.full_name, kept.full_name), ('phone', gone.phone, kept.phone), ('email', gone.email, kept.email)) as v(field, old_value, other)
  where v.old_value is not null and v.old_value is distinct from v.other;

  update public.recurrence_requests r set status = 'cancelled'
  where r.customer_id = stale and r.status = 'pending'
    and exists (select 1 from public.recurrence_requests k where k.customer_id = keep and k.status = 'pending' and k.professional_service_id = r.professional_service_id);
  update public.customer_packages p set package_id = null
  where p.customer_id = stale and p.status = 'pending'
    and exists (select 1 from public.customer_packages k where k.customer_id = keep and k.status = 'pending' and k.package_id = p.package_id);

  update public.appointments set customer_id = keep where customer_id = stale;
  update public.recurrence_series set customer_id = keep where customer_id = stale;
  update public.recurrence_requests set customer_id = keep where customer_id = stale;
  update public.customer_packages set customer_id = keep where customer_id = stale;

  insert into public.customer_phone_history (customer_id, user_id, field, old_value, reason)
  select keep, kept.user_id, 'note', n.note, 'merge' from public.professional_customer_notes n
  where n.customer_id = stale and exists (select 1 from public.professional_customer_notes k where k.customer_id = keep and k.professional_id = n.professional_id);
  insert into public.professional_customer_notes (professional_id, customer_id, note, updated_at)
  select professional_id, keep, note, updated_at from public.professional_customer_notes where customer_id = stale
  on conflict do nothing;

  update public.customer_links set customer_id = keep where customer_id = stale;

  delete from public.customers where id = stale;
  update public.customers set email = coalesce(email, gone.email), phone = coalesce(phone, gone.phone) where id = keep;
end;
$function$;

-- Restore 0117 update_my_profile.
create or replace function public.update_my_profile(p_full_name text, p_phone text, p_nickname text default null::text)
returns json
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  actor uuid := auth.uid();
  typed text := nullif(btrim(p_phone), '');
  next_phone text;
  current_phone text;
begin
  if actor is null then
    raise exception using errcode = '42501', message = 'FORBIDDEN';
  end if;
  if btrim(coalesce(p_full_name, '')) = '' or char_length(btrim(coalesce(p_nickname, ''))) > 30 then
    raise exception using errcode = 'P0017', message = 'PROFILE_INVALID';
  end if;

  select phone into current_phone from public.profiles where user_id = actor for update;
  if typed is not null then
    next_phone := public.normalize_br_phone(typed);
    if next_phone is null then
      if regexp_replace(typed, '\D', '', 'g') = '' or not exists (select 1 from public.customers c where c.user_id = actor and c.phone is not null and public.same_phone(c.phone, typed)) then
        raise exception using errcode = 'P0017', message = 'PROFILE_INVALID';
      end if;
      next_phone := current_phone;
    end if;
  end if;

  if next_phone is not null and next_phone is distinct from current_phone and (
      (select count(*) from public.phone_attempts t where t.user_id = actor and t.kind = 'refused' and t.at > clock_timestamp() - interval '1 day') >= 3
      or (select count(*) from public.phone_attempts t where t.user_id = actor and t.kind = 'changed' and t.at > clock_timestamp() - interval '1 day') >= 1
      or (select count(*) from public.phone_attempts t where t.user_id = actor and t.kind = 'changed' and t.at > clock_timestamp() - interval '30 days') >= 3) then
    raise exception using errcode = 'P0069', message = 'PHONE_CHANGE_LIMIT';
  end if;

  begin
    update public.profiles
    set full_name = btrim(p_full_name), nickname = nullif(btrim(p_nickname), ''), phone = next_phone, phone_taken = phone_taken and next_phone is null, updated_at = clock_timestamp()
    where user_id = actor;
  exception when unique_violation then
    insert into public.phone_attempts (user_id, kind) values (actor, 'refused');
    perform set_config('response.status', '400', true);

    return json_build_object('code', 'P0066', 'message', 'PHONE_TAKEN', 'details', null, 'hint', null);
  end;

  if next_phone is distinct from current_phone then
    if current_phone is null and not exists (select 1 from public.phone_attempts t where t.user_id = actor and t.kind = 'first') then
      insert into public.phone_attempts (user_id, kind) values (actor, 'first');
    elsif next_phone is not null then
      insert into public.phone_attempts (user_id, kind) values (actor, 'changed');
    elsif not exists (select 1 from public.phone_attempts t where t.user_id = actor and t.kind = 'first') then
      insert into public.phone_attempts (user_id, kind) values (actor, 'first');
    end if;
    if next_phone is not null then
      begin
        perform public.claim_my_records();
      exception when others then
        raise warning 'claim after phone change skipped: %', sqlerrm;
      end;
    end if;
  end if;

  return null;
end;
$function$;

-- Restore history reason check after remapping phone_conflict rows.
update public.customer_phone_history set reason = 'sync' where reason = 'phone_conflict';
alter table public.customer_phone_history drop constraint customer_phone_history_reason_check;
alter table public.customer_phone_history add constraint customer_phone_history_reason_check
  check (reason in ('migration', 'confirmed', 'shared_number', 'merge', 'sync', 'release'));

delete from supabase_migrations.schema_migrations where version = '0119';

commit;
