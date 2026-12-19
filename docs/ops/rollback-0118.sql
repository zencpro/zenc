-- Rollback of 0118 (staff field). Code first, then this, with psql -v ON_ERROR_STOP=1.
-- Loses: the lookup log, the "shown" marks and the photo copies. Joins made or refused stay; joins undone as name mismatches stay undone.
begin;

drop function public.link_record(uuid, uuid, text, boolean);
CREATE OR REPLACE FUNCTION public.link_record(p_customer uuid, p_user uuid, p_by text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare rec public.customers%rowtype; mine public.customers%rowtype; shop uuid; proven boolean := false;
begin
  select shop_id into shop from public.customers where id = p_customer;
  if shop is null then return p_customer; end if;
  perform pg_advisory_xact_lock(hashtextextended('link:' || shop || ':' || p_user, 0));
  select * into rec from public.customers where id = p_customer for update;
  -- Merged away while this one waited: what stands is the account's record there.
  if not found then return coalesce((select c.id from public.customers c where c.shop_id = shop and c.user_id = p_user), p_customer); end if;
  if rec.user_id is not null or not rec.active or rec.anonymized_at is not null then return p_customer; end if;
  -- Refused once: that business and account never join by themselves again, nor that record by that number.
  if exists (select 1 from public.customer_links l where l.shop_id = shop and l.ended_reason = 'refused'
      and (l.user_id = p_user or (p_by = 'phone' and l.customer_id = rec.id and public.same_phone(l.typed_phone, rec.phone)))) then
    return p_customer;
  end if;

  select * into mine from public.customers where shop_id = shop and user_id = p_user for update;
  if mine.id is not null then
    proven := exists (select 1 from public.appointments a where a.customer_id = mine.id and a.status = 'completed' and public.booked_by_account(a.id));
    -- Merging a number-only match into a record that proved nothing would lift its restrictions: it waits.
    if p_by = 'phone' and not proven and not public.link_restricted(mine.id) then return p_customer; end if;
  end if;

  if p_by = 'phone' then
    -- Only what is ahead or still active follows a number; the older history stays with the business.
    update public.appointments set hidden_from_customer = true
    where customer_id = rec.id and (status in ('cancelled', 'completed', 'no_show') or ends_at < clock_timestamp());
    update public.customer_packages p set hidden_from_customer = true
    where p.customer_id = rec.id and (p.status in ('completed', 'ended', 'expired') or (p.status = 'active'
      and (select coalesce(sum(i.quantity), 0) from public.customer_package_items i where i.customer_package_id = p.id)
        <= (select count(*) from public.appointments a join public.customer_package_items i on i.id = a.customer_package_item_id
            where i.customer_package_id = p.id and a.status in ('scheduled', 'confirmed', 'completed'))));
  end if;

  insert into public.customer_links (shop_id, customer_id, user_id, matched_by, typed_name, typed_phone, typed_email, confirmed_at)
  values (shop, coalesce(mine.id, rec.id), p_user, p_by, rec.full_name, rec.phone, rec.email, case when proven then clock_timestamp() end);

  if mine.id is null then
    update public.customers set user_id = p_user, updated_at = clock_timestamp() where id = rec.id;

    return rec.id;
  end if;
  perform public.merge_customers(mine.id, rec.id);

  return mine.id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.link_for_staff(p_customer uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare rec public.customers%rowtype; account uuid; how text;
begin
  select * into rec from public.customers where id = p_customer;
  if not found or rec.user_id is not null or not (public.is_shop_owner(rec.shop_id) or public.is_shop_professional(rec.shop_id)) then
    return p_customer;
  end if;
  begin
    select u.id, 'email' into account, how from auth.users u join public.profiles p on p.user_id = u.id and p.role = 'customer'
    where lower(u.email) = lower(rec.email) and u.email_confirmed_at is not null;
    if account is null and (select email_claim_enabled from public.app_settings) then
      select u.id, 'phone' into account, how from public.profiles p join auth.users u on u.id = p.user_id
      where p.role = 'customer' and p.phone = public.normalize_br_phone(rec.phone) and u.email_confirmed_at is not null;
    end if;
    if account is not null then
      p_customer := public.link_record(p_customer, account, how);
      if exists (select 1 from public.customers c where c.id = p_customer and c.user_id = account) then
        -- The notices of this very action say the business booked for the person, once.
        perform set_config('zenc.linked', p_customer::text, true);
      end if;
    end if;
  exception when others then
    raise warning 'customer link skipped: %', sqlerrm;
  end;

  return p_customer;
end;
$function$;

CREATE OR REPLACE FUNCTION public.find_or_create_customer_internal(target_shop uuid, target_name text, target_email text, target_phone text, by_professional uuid)
 RETURNS TABLE(id uuid, full_name text, has_account boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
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
    -- A concurrent request created the same email first.
    select * into found_row from public.customers c where c.shop_id = target_shop and lower(c.email) = clean_email;
    if not found then
      raise;
    end if;
  end;

  -- An account's e-mail joins at once, through the same function as every join.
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

CREATE OR REPLACE FUNCTION public.copy_account_to_confirmed_customer()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  account public.profiles%rowtype;
  offered text := public.normalize_br_phone(new.phone);
begin
  if new.user_id is null then
    new.confirmed_at := null;

    return new;
  end if;
  if new.confirmed_at is null or (tg_op = 'UPDATE' and old.confirmed_at is not null) then
    return new;
  end if;

  select * into account from public.profiles where user_id = new.user_id;
  if account.phone is null and offered is not null then
    begin
      update public.profiles set phone = offered where user_id = new.user_id;
      account.phone := offered;
    exception when unique_violation then
      null;  -- another account holds the number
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

  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.guard_customer_account_fields()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.confirmed_at := null;

    return new;
  end if;

  new.confirmed_at := old.confirmed_at;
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

CREATE OR REPLACE FUNCTION public.sync_account_to_customers()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
begin
  -- A record can hold its own number or name (from before it was confirmed, or typed by its shop): what is replaced is kept.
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

  return null;
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_my_customer(target_customer_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  me public.professionals%rowtype;
  cust public.customers%rowtype;
begin
  select * into me from public.professionals where user_id = auth.uid() and active;
  if not found then
    raise exception using errcode = 'P0019', message = 'PROFESSIONAL_NOT_LINKED';
  end if;
  if not public.is_my_client(target_customer_id) then
    raise exception using errcode = 'P0007', message = 'CUSTOMER_UNAVAILABLE';
  end if;

  select * into cust from public.customers where id = target_customer_id;

  return jsonb_build_object(
    'customer', jsonb_build_object(
      'id', cust.id, 'full_name', cust.full_name, 'phone', cust.phone, 'email', cust.email, 'has_account', cust.user_id is not null
    ),
    'stats', (
      select jsonb_build_object(
        'visits', count(*) filter (where a.status = 'completed'),
        'cancelled', count(*) filter (where a.status = 'cancelled'),
        'no_show', count(*) filter (where a.status = 'no_show'),
        'last_visit_at', max(a.starts_at) filter (where a.status = 'completed'),
        'next_visit_at', min(a.starts_at) filter (where a.status in ('scheduled', 'confirmed') and a.starts_at > now()),
        'favorite_service', (
          select f.service_name_snapshot
          from public.appointments f
          where f.professional_id = me.id and f.customer_id = cust.id and f.status = 'completed'
          group by f.service_name_snapshot
          order by count(*) desc, f.service_name_snapshot
          limit 1
        )
      )
      from public.appointments a
      where a.professional_id = me.id and a.customer_id = cust.id
    ),
    'note', (select n.note from public.professional_customer_notes n where n.professional_id = me.id and n.customer_id = cust.id),
    'history', coalesce((
      select jsonb_agg(to_jsonb(h) order by h.starts_at desc)
      from (
        select a.id, a.starts_at, a.service_name_snapshot as service_name, a.status
        from public.appointments a
        where a.professional_id = me.id and a.customer_id = cust.id
        order by a.starts_at desc
        limit 20
      ) h
    ), '[]'::jsonb)
  );
end;
$function$;

revoke all on function public.link_record(uuid, uuid, text) from public, anon, authenticated;

drop trigger profiles_sync_customers on public.profiles;
create trigger profiles_sync_customers after update of full_name, phone on public.profiles for each row execute function public.sync_account_to_customers();
drop function public.name_words(text);
drop function public.names_share(text, text);
drop function public.contact_hash(text);
drop function public.was_shown(uuid, uuid);
drop function public.undo_mismatched_joins();
drop function public.count_lookup(uuid, text, boolean);
drop function public.staff_scope(uuid);
drop function public.search_shop_customers(uuid, text);
drop function public.account_by_contact(text, text);
drop function public.show_name(uuid, uuid);
drop function public.lookup_contact(uuid, text);
drop function public.pick_zenc_match(uuid, text);
drop function public.preview_record(uuid);
do $$ begin if exists (select 1 from pg_extension where extname = 'pg_cron') then perform cron.unschedule('zenc-purge-contact-logs'); end if; end $$;
drop function public.purge_contact_logs();
drop table public.zenc_shown;
drop table public.zenc_lookups;
alter table public.customers drop column avatar_path;
update public.customer_links set ended_reason = 'contact_corrected' where ended_reason = 'name_mismatch';
alter table public.customer_links drop constraint customer_links_ended_reason_check;
alter table public.customer_links add constraint customer_links_ended_reason_check CHECK ((ended_reason = ANY (ARRAY['refused'::text, 'contact_corrected'::text, 'account_deleted'::text])));
delete from supabase_migrations.schema_migrations where version = '0118';

commit;
