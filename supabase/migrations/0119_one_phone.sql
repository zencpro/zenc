-- One phone, one customer (0119): each normalised BR phone belongs to at most one active record per business;
-- a Zenc account's phone can only be used by picking that account; unverified phone joins require a first-name match.

-- 1. Precheck: count duplicate active normalised phones per business. Never edits data.
create function public.duplicate_active_phones()
returns table (businesses int, numbers int)
language sql stable security definer set search_path to '' as $$
  with dupes as (
    select c.shop_id, public.normalize_br_phone(c.phone) as norm_phone
    from public.customers c
    where c.active and c.anonymized_at is null and public.normalize_br_phone(c.phone) is not null
    group by c.shop_id, public.normalize_br_phone(c.phone)
    having count(*) > 1
  )
  select count(distinct shop_id)::int as businesses, count(*)::int as numbers
  from dupes;
$$;
revoke all on function public.duplicate_active_phones() from public, anon, authenticated;
grant execute on function public.duplicate_active_phones() to service_role;

do $$
declare
  dupe_businesses int;
  dupe_numbers int;
begin
  select businesses, numbers into dupe_businesses, dupe_numbers from public.duplicate_active_phones();
  if dupe_numbers > 0 then
    raise exception 'ONE_PHONE_PRECHECK: % duplicate number(s) in % business(es); resolve them before 0119', dupe_numbers, dupe_businesses;
  end if;
end;
$$;

-- 2. History reason for phone conflicts kept out of sync/confirmation.
alter table public.customer_phone_history drop constraint customer_phone_history_reason_check;
alter table public.customer_phone_history add constraint customer_phone_history_reason_check
  check (reason in ('migration', 'confirmed', 'shared_number', 'merge', 'sync', 'release', 'phone_conflict'));

-- 3. First-name guard (replaces names_share) and undo.
create function public.first_names_match(p_typed text, p_full_name text, p_nickname text) returns boolean
language sql stable set search_path to '' as $$
  with typed_words as (
    select public.name_words(p_typed) as w
  ),
  first_typed as (
    select w[1] as t from typed_words where cardinality(w) >= 1
  ),
  account_first as (
    select (public.name_words(p_full_name))[1] as c
    union all
    select unnest(public.name_words(p_nickname)) as c
  )
  select exists (
    select 1
    from first_typed ft
    join account_first af on af.c is not null
    where ft.t = af.c
      or (length(ft.t) >= 3 and starts_with(af.c, ft.t))
      or (length(af.c) >= 3 and starts_with(ft.t, af.c))
  );
$$;
revoke all on function public.first_names_match(text, text, text) from public, anon, authenticated;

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

  if p_by = 'phone' and not p_checked and not (
    select public.first_names_match(rec.full_name, p.full_name, p.nickname)
    from public.profiles p where p.user_id = p_user
  ) then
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

create or replace function public.undo_mismatched_joins() returns integer
language plpgsql security definer set search_path to '' as $$
declare rec record; own uuid; undone integer := 0;
begin
  for rec in
    select c.id, c.shop_id, c.user_id from public.customers c
    where c.user_id is not null and public.link_restricted(c.id) and c.confirmed_at is null and exists (
      select 1 from public.customer_links l join public.profiles p on p.user_id = l.user_id
      where l.customer_id = c.id and l.ended_at is null and l.matched_by = 'phone' and not l.checked
        and not public.first_names_match(l.typed_name, p.full_name, p.nickname))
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

drop function public.names_share(text, text);

do $$
declare
  undone integer;
begin
  undone := public.undo_mismatched_joins();
  raise notice 'undo_mismatched_joins: % link(s) undone', undone;
end;
$$;

-- 4. Race-proof uniqueness backstop.
create unique index customers_shop_phone_key
  on public.customers (shop_id, public.normalize_br_phone(phone))
  where active and anonymized_at is null and public.normalize_br_phone(phone) is not null;

-- 5. Phone owner guard trigger (runs after customers_a_guard_account_fields and customers_b_copy_account).
create or replace function public.guard_customer_account_fields()
returns trigger
language plpgsql
set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
begin
  perform set_config('zenc.direct_write', case when current_user = 'authenticated' then '1' else '' end, true);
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

create function public.check_customer_phone_owner() returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  n text;
  reactivating boolean;
  existing_name text;
  account uuid;
  is_staff boolean;
begin
  if not new.active or new.anonymized_at is not null then
    return new;
  end if;
  n := public.normalize_br_phone(new.phone);
  if n is null then
    return new;
  end if;
  reactivating := tg_op = 'UPDATE' and not old.active and new.active;
  if tg_op = 'UPDATE' and not reactivating and n is not distinct from public.normalize_br_phone(old.phone) then
    return new;
  end if;

  perform pg_advisory_xact_lock(hashtextextended('phone:' || new.shop_id || ':' || n, 0));

  -- Own business check: staff writes refuse with P0071; non-staff writes drop the conflicting phone and log phone_conflict.
  is_staff := public.is_shop_owner(new.shop_id) or public.is_shop_professional(new.shop_id);
  select c.full_name into existing_name
  from public.customers c
  where c.shop_id = new.shop_id
    and c.id is distinct from new.id
    and c.active
    and c.anonymized_at is null
    and public.normalize_br_phone(c.phone) = n
  limit 1;
  if existing_name is not null then
    if is_staff then
      raise exception using errcode = 'P0071', message = 'CUSTOMER_PHONE_IN_USE', detail = existing_name;
    end if;
    if new.id is not null then
      insert into public.customer_phone_history (customer_id, user_id, field, old_value, reason)
      values (new.id, new.user_id, 'phone', new.phone, 'phone_conflict');
    end if;
    new.phone := null;

    return new;
  end if;

  -- Zenc account check: skipped on reactivation, non-staff callers, picked contacts, and trusted same-account writes.
  -- The trigger never calls count_lookup (raising an exception would roll back the lookup row); it requires a recent lookup_contact row.
  if reactivating or not is_staff then
    return new;
  end if;
  if coalesce(current_setting('zenc.pick', true), '') = n then
    return new;
  end if;

  account := public.account_by_contact(n, null);
  if new.user_id is not null and new.user_id = account
    and (coalesce(current_setting('zenc.direct_write', true), '') <> '1' or (tg_op = 'UPDATE' and new.user_id = old.user_id)) then
    return new;
  end if;

  if not exists (
    select 1 from public.zenc_lookups l
    where l.shop_id = new.shop_id
      and l.actor = auth.uid()
      and l.term_hash = public.contact_hash(n)
      and l.at > clock_timestamp() - interval '1 hour'
  ) then
    raise exception using errcode = 'P0070', message = 'LOOKUP_REQUIRED';
  end if;
  if account is not null then
    raise exception using errcode = 'P0072', message = 'PHONE_ZENC_ACCOUNT', detail = public.partial_name(account);
  end if;

  return new;
end;
$function$;
revoke all on function public.check_customer_phone_owner() from public, anon, authenticated;

create trigger customers_c_phone_owner
  before insert or update on public.customers
  for each row execute function public.check_customer_phone_owner();

-- 6. RPC and trigger updates.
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
    if number is not null then
      perform set_config('zenc.pick', number, true);
    end if;
    insert into public.customers (shop_id, full_name, email, phone, created_by_professional_id)
    values (me.shop, public.partial_name(account), mail, number, me.professional) returning * into rec;
    perform set_config('zenc.pick', '', true);
  end if;
  if rec.user_id is null then
    perform public.show_name(rec.id, account);
  end if;

  return jsonb_build_object('id', rec.id, 'name', rec.full_name);
end;
$$;

create or replace function public.find_or_create_customer_internal(target_shop uuid, target_name text, target_email text, target_phone text, by_professional uuid)
returns table(id uuid, full_name text, has_account boolean)
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  clean_name text := nullif(btrim(target_name), '');
  clean_email text := lower(nullif(btrim(target_email), ''));
  norm_phone text := public.normalize_br_phone(target_phone);
  clean_phone text := coalesce(norm_phone, nullif(regexp_replace(coalesce(target_phone, ''), '\D', '', 'g'), ''));
  account_id uuid;
  found_row public.customers;
  err_constraint text;
  winner_name text;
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

  if account_id is not null and norm_phone is not null and public.account_by_contact(norm_phone, null) = account_id then
    perform set_config('zenc.pick', norm_phone, true);
  end if;

  begin
    insert into public.customers (shop_id, user_id, full_name, email, phone, created_by_professional_id)
    values (target_shop, null, clean_name, clean_email, clean_phone, by_professional)
    returning * into found_row;
    perform set_config('zenc.pick', '', true);
  exception when unique_violation then
    perform set_config('zenc.pick', '', true);
    get stacked diagnostics err_constraint = constraint_name;
    if err_constraint = 'customers_shop_phone_key' then
      select c.full_name into winner_name
      from public.customers c
      where c.shop_id = target_shop and c.active and c.anonymized_at is null
        and public.normalize_br_phone(c.phone) = norm_phone
      limit 1;
      raise exception using errcode = 'P0071', message = 'CUSTOMER_PHONE_IN_USE', detail = winner_name;
    end if;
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

create or replace function public.copy_account_to_confirmed_customer()
returns trigger
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  account public.profiles%rowtype;
  offered text := public.normalize_br_phone(new.phone);
  account_norm text;
  has_conflict boolean := false;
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

  account_norm := public.normalize_br_phone(account.phone);
  if account_norm is not null then
    has_conflict := exists (
      select 1 from public.customers c
      where c.shop_id = new.shop_id and c.id is distinct from new.id
        and c.active and c.anonymized_at is null
        and public.normalize_br_phone(c.phone) = account_norm
    );
  end if;

  if tg_op = 'UPDATE' then
    if old.full_name is not null and nullif(btrim(account.full_name), '') is not null and old.full_name is distinct from nullif(btrim(account.full_name), '') then
      insert into public.customer_phone_history (customer_id, user_id, field, old_value, reason)
      values (new.id, new.user_id, 'full_name', old.full_name, 'confirmed');
    end if;
    if has_conflict then
      insert into public.customer_phone_history (customer_id, user_id, field, old_value, reason)
      values (new.id, new.user_id, 'phone', account.phone, 'phone_conflict');
    elsif old.phone is not null and account.phone is not null and old.phone is distinct from account.phone then
      insert into public.customer_phone_history (customer_id, user_id, field, old_value, reason)
      values (new.id, new.user_id, 'phone', old.phone, 'confirmed');
    end if;
  end if;

  new.full_name := coalesce(nullif(btrim(account.full_name), ''), new.full_name);
  if not has_conflict then
    new.phone := coalesce(account.phone, new.phone);
  end if;
  new.avatar_path := account.avatar_path;

  return new;
end;
$function$;

create or replace function public.sync_account_to_customers()
returns trigger
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  rec record;
  new_norm text := public.normalize_br_phone(new.phone);
  has_conflict boolean;
begin
  if new.phone is distinct from old.phone then
    for rec in
      select c.id, c.shop_id, c.user_id, c.phone
      from public.customers c
      where c.user_id = new.user_id and c.confirmed_at is not null and c.phone is distinct from new.phone
      for update
    loop
      has_conflict := new_norm is not null and exists (
        select 1 from public.customers o
        where o.shop_id = rec.shop_id and o.id <> rec.id
          and o.active and o.anonymized_at is null
          and public.normalize_br_phone(o.phone) = new_norm
      );
      if has_conflict then
        insert into public.customer_phone_history (customer_id, user_id, field, old_value, reason)
        values (rec.id, rec.user_id, 'phone', new.phone, 'phone_conflict');
      else
        if rec.phone is not null then
          insert into public.customer_phone_history (customer_id, user_id, field, old_value, reason)
          values (rec.id, rec.user_id, 'phone', rec.phone, 'sync');
        end if;
        update public.customers set phone = new.phone, updated_at = clock_timestamp() where id = rec.id;
      end if;
    end loop;
  end if;

  if new.full_name is distinct from old.full_name and nullif(btrim(new.full_name), '') is not null then
    insert into public.customer_phone_history (customer_id, user_id, field, old_value, reason)
    select c.id, c.user_id, 'full_name', c.full_name, 'sync'
    from public.customers c
    where c.user_id = new.user_id and c.confirmed_at is not null and c.full_name is not null and c.full_name is distinct from btrim(new.full_name);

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

create or replace function public.merge_customers(keep uuid, stale uuid)
returns void
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  kept public.customers%rowtype;
  gone public.customers%rowtype;
  account_phone text;
  account_norm text;
  next_phone text;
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

  next_phone := coalesce(kept.phone, gone.phone);
  if kept.confirmed_at is not null and kept.user_id is not null then
    select p.phone into account_phone from public.profiles p where p.user_id = kept.user_id;
    account_norm := public.normalize_br_phone(account_phone);
    if account_phone is not null then
      if account_norm is not null and exists (
        select 1 from public.customers o
        where o.shop_id = kept.shop_id and o.id <> keep
          and o.active and o.anonymized_at is null
          and public.normalize_br_phone(o.phone) = account_norm
      ) then
        insert into public.customer_phone_history (customer_id, user_id, field, old_value, reason)
        values (keep, kept.user_id, 'phone', account_phone, 'phone_conflict');
      else
        next_phone := account_phone;
      end if;
    end if;
  end if;

  update public.customers set email = coalesce(email, gone.email), phone = next_phone where id = keep;
end;
$function$;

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
  err_constraint text;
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
    get stacked diagnostics err_constraint = constraint_name;
    if err_constraint = 'profiles_phone_key' then
      insert into public.phone_attempts (user_id, kind) values (actor, 'refused');
      perform set_config('response.status', '400', true);

      return json_build_object('code', 'P0066', 'message', 'PHONE_TAKEN', 'details', null, 'hint', null);
    end if;
    raise;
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
