-- Cliente Zenc 2a-i: name and phone live on the account and reach a shop's record only once that record is CONFIRMED (the customer booked there,
-- or a visit was completed). Until then the record keeps what the shop typed. Spec: docs/superpowers/specs/2026-12-17-hub/part-2-cliente-zenc.md.

-- National digits of a Brazilian number, or null when it is not one (foreign, too short, no area code).
create function public.normalize_br_phone(p text)
returns text
language plpgsql
immutable
set search_path = pg_catalog, pg_temp
as $$
declare d text := regexp_replace(coalesce(p, ''), '\D', '', 'g');
begin
  if length(d) > 11 and d like '55%' then d := substr(d, 3); end if;
  if d like '0%' then
    d := substr(d, 2);
    if length(d) in (12, 13) then d := substr(d, 3); end if;  -- carrier code
  end if;
  if length(d) = 10 and substr(d, 3, 1) ~ '[6-9]' then d := substr(d, 1, 2) || '9' || substr(d, 3); end if;  -- mobile from before the 9th digit

  return case when d ~ '^[1-9][1-9]9[0-9]{8}$' or d ~ '^[1-9][1-9][2-5][0-9]{7}$' then d end;
end;
$$;

-- Two ways of writing one phone (mask, +55, 9th digit).
create function public.same_phone(a text, b text)
returns boolean
language sql
immutable
set search_path = pg_catalog, public, pg_temp
as $$
  select coalesce(public.normalize_br_phone(a), regexp_replace(coalesce(a, ''), '\D', '', 'g')) = coalesce(public.normalize_br_phone(b), regexp_replace(coalesce(b, ''), '\D', '', 'g'));
$$;

revoke all on function public.normalize_br_phone(text), public.same_phone(text, text) from public, anon;
-- service_role too: it writes profiles (staff invites), and the phone check calls the function as the writer.
grant execute on function public.normalize_br_phone(text), public.same_phone(text, text) to authenticated, service_role;

alter table public.profiles
  add column phone text,
  add constraint profiles_phone_normal check (phone is null or phone = public.normalize_br_phone(phone));
grant select (phone) on table public.profiles to authenticated;  -- profiles_select_self: only one's own

alter table public.customers add column confirmed_at timestamptz;

-- Every value of a record (or account) that something here replaced or could not keep. Nothing is lost silently. Service role only.
create table public.customer_phone_history (
  id bigint generated always as identity primary key,
  customer_id uuid,
  user_id uuid,
  field text not null check (field in ('phone', 'full_name', 'email', 'note')),
  old_value text not null,
  reason text not null check (reason in ('migration', 'confirmed', 'shared_number', 'merge', 'sync')),
  created_at timestamptz not null default clock_timestamp()
);
alter table public.customer_phone_history enable row level security;
revoke all on table public.customer_phone_history from public, anon, authenticated;

-- ---- Data: before the triggers exist, so nothing syncs on its own while it runs. ----

update public.customers c
set confirmed_at = clock_timestamp()
where c.user_id is not null
  and exists (select 1 from public.appointments a where a.customer_id = c.id and (a.source = 'customer' or a.status = 'completed'));

-- Each account's phone: a confirmed record (newest first), else the signup phone, else another record.
create temporary table chosen_phone as
with candidates as (
  select c.user_id, public.normalize_br_phone(c.phone) as phone, case when c.confirmed_at is null then 3 else 1 end as rank, c.updated_at
  from public.customers c where c.user_id is not null
  union all
  select u.id, public.normalize_br_phone(u.raw_user_meta_data ->> 'phone'), 2, u.created_at from auth.users u
),
chosen as (
  select distinct on (user_id) user_id, phone, rank from candidates where phone is not null order by user_id, rank, updated_at desc
),
shared as (
  select phone from chosen group by phone having count(*) > 1
)
select chosen.user_id, chosen.phone, chosen.rank, chosen.phone in (select phone from shared) as is_shared from chosen;

insert into public.customer_phone_history (user_id, field, old_value, reason)
select user_id, 'phone', phone, 'shared_number' from chosen_phone where is_shared;

update public.profiles p set phone = c.phone from chosen_phone c where p.user_id = c.user_id and not c.is_shared;

-- Confirmed records take the account's name and phone; what they had is kept in the history. Unconfirmed and walk-in records are not touched.
insert into public.customer_phone_history (customer_id, user_id, field, old_value, reason)
select c.id, c.user_id, v.field, v.old_value, 'migration'
from public.customers c
join public.profiles p on p.user_id = c.user_id
cross join lateral (values
  ('full_name', c.full_name, nullif(btrim(p.full_name), '')),
  ('phone', c.phone, case when exists (select 1 from chosen_phone ch where ch.user_id = c.user_id and ch.rank < 3) then p.phone end)
) as v(field, old_value, new_value)
where c.confirmed_at is not null and v.old_value is not null and v.new_value is not null and v.old_value is distinct from v.new_value;

update public.customers c
set full_name = coalesce(nullif(btrim(p.full_name), ''), c.full_name), phone = coalesce(own.phone, c.phone), updated_at = clock_timestamp()
from public.profiles p
left join lateral (select p.phone from chosen_phone ch where ch.user_id = p.user_id and ch.rank < 3) own on true
where p.user_id = c.user_id and c.confirmed_at is not null
  and (coalesce(nullif(btrim(p.full_name), ''), c.full_name), coalesce(own.phone, c.phone)) is distinct from (c.full_name, c.phone);

drop table chosen_phone;

create unique index profiles_phone_key on public.profiles (phone) where phone is not null;

-- ---- Triggers. ----

-- A direct write by the app (the owner's form): it cannot confirm a record, and on a confirmed one it cannot change what is the account's.
-- Security invoker on purpose: inside a definer function current_user is not "authenticated" (same test as guard_account_link).
create function public.guard_customer_account_fields()
returns trigger
language plpgsql
set search_path = pg_catalog, public, pg_temp
as $$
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
$$;

-- When a record becomes confirmed it takes the account's name and phone; an account without a phone takes the record's when it is free.
create function public.copy_account_to_confirmed_customer()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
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
$$;

-- Trigger names run in order: the guard first.
create trigger customers_a_guard_account_fields before insert or update on public.customers for each row execute function public.guard_customer_account_fields();
create trigger customers_b_copy_account before insert or update on public.customers for each row execute function public.copy_account_to_confirmed_customer();

-- A change on the account reaches every confirmed record; only what changed.
create function public.sync_account_to_customers()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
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
$$;

create trigger profiles_sync_customers after update of full_name, phone on public.profiles for each row execute function public.sync_account_to_customers();

-- The customer booked, or a visit that already started was completed: the record is confirmed. It must never fail or hold up the action,
-- so a locked record is skipped (the next visit confirms it) and any error is swallowed.
create function public.confirm_customer_from_appointment()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
begin
  if (tg_op = 'INSERT' and new.source = 'customer')
    or (new.status = 'completed' and new.starts_at <= clock_timestamp() and (tg_op = 'INSERT' or old.status is distinct from new.status)) then
    begin
      update public.customers set confirmed_at = clock_timestamp()
      where id in (select c.id from public.customers c where c.id = new.customer_id and c.user_id is not null and c.confirmed_at is null for no key update skip locked);
    exception when others then
      raise warning 'customer confirmation skipped: %', sqlerrm;
    end;
  end if;

  return null;
end;
$$;

create trigger appointments_confirm_customer after insert or update of status on public.appointments for each row execute function public.confirm_customer_from_appointment();

revoke all on function public.guard_customer_account_fields(), public.copy_account_to_confirmed_customer(), public.sync_account_to_customers(), public.confirm_customer_from_appointment() from public, anon, authenticated;

-- ---- Merging two records of one account in one shop (all five referring tables). ----

create function public.merge_customers(keep uuid, stale uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare kept public.customers%rowtype; gone public.customers%rowtype;
begin
  select * into kept from public.customers where id = keep for update;
  select * into gone from public.customers where id = stale for update;

  insert into public.customer_phone_history (customer_id, user_id, field, old_value, reason)
  select keep, kept.user_id, v.field, v.old_value, 'merge'
  from (values ('full_name', gone.full_name, kept.full_name), ('phone', gone.phone, kept.phone), ('email', gone.email, kept.email)) as v(field, old_value, other)
  where v.old_value is not null and v.old_value is distinct from v.other;

  -- Both records may hold a pending request for the same thing (one pending is allowed): the older record's copy is withdrawn, not deleted.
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

  delete from public.customers where id = stale;
  update public.customers set email = coalesce(email, gone.email), phone = coalesce(phone, gone.phone) where id = keep;
end;
$$;

-- Records without account in one shop that carry the account's confirmed e-mail join it. Returns how many.
create function public.claim_shop_records(actor uuid, shop uuid, account_email text)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare walk_in record; mine uuid; joined integer := 0;
begin
  for walk_in in
    select c.id from public.customers c where c.shop_id = shop and c.user_id is null and c.active and lower(c.email) = lower(account_email) order by c.created_at, c.id for update
  loop
    select c.id into mine from public.customers c where c.shop_id = shop and c.user_id = actor;
    if mine is null then
      update public.customers set user_id = actor where id = walk_in.id;
    else
      perform public.merge_customers(mine, walk_in.id);
    end if;
    joined := joined + 1;
  end loop;

  return joined;
end;
$$;

create function public.record_signup_consents(actor uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare meta jsonb; terms text; privacy text;
begin
  select coalesce(raw_user_meta_data, '{}'::jsonb) into meta from auth.users where id = actor;
  terms := nullif(btrim(meta ->> 'accepted_terms_version'), '');
  privacy := coalesce(nullif(btrim(meta ->> 'accepted_privacy_version'), ''), terms);
  if terms is not null then
    insert into public.consents (user_id, kind, version) values (actor, 'terms', terms) on conflict do nothing;
  end if;
  if privacy is not null then
    insert into public.consents (user_id, kind, version) values (actor, 'privacy', privacy) on conflict do nothing;
  end if;
end;
$$;

revoke all on function public.merge_customers(uuid, uuid), public.claim_shop_records(uuid, uuid, text), public.record_signup_consents(uuid) from public, anon, authenticated;

-- Called once at sign-in: the walk-in history under the account's confirmed e-mail, in every business. Phones never claim.
create function public.claim_my_records()
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare actor uuid := auth.uid(); account_email text; account_confirmed boolean; shop record; joined integer := 0;
begin
  if actor is null or coalesce((select role::text from public.profiles where user_id = actor), '') <> 'customer' then
    raise exception using errcode = '42501', message = 'FORBIDDEN';
  end if;

  perform public.record_signup_consents(actor);
  select email, email_confirmed_at is not null into account_email, account_confirmed from auth.users where id = actor;
  if account_confirmed and (select email_claim_enabled from public.app_settings) then
    for shop in select distinct c.shop_id from public.customers c where c.user_id is null and c.active and lower(c.email) = lower(account_email) loop
      joined := joined + public.claim_shop_records(actor, shop.shop_id, account_email);
    end loop;
  end if;

  return joined;
end;
$$;

revoke all on function public.claim_my_records() from public, anon;
grant execute on function public.claim_my_records() to authenticated;

create or replace function public.ensure_my_customer(p_shop_id uuid)
returns public.customers
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  actor uuid := auth.uid();
  account_email text;
  account_confirmed boolean;
  meta jsonb;
  result public.customers;
begin
  if actor is null
    or coalesce((select role::text from public.profiles where user_id = actor), '') <> 'customer'
  then
    raise exception using errcode = '42501', message = 'FORBIDDEN';
  end if;

  if not exists (select 1 from public.shops where id = p_shop_id) then
    raise exception using errcode = 'P0007', message = 'CUSTOMER_UNAVAILABLE';
  end if;

  select email, email_confirmed_at is not null, coalesce(raw_user_meta_data, '{}'::jsonb)
  into account_email, account_confirmed, meta
  from auth.users where id = actor;

  if account_confirmed and (select email_claim_enabled from public.app_settings) then
    perform public.claim_shop_records(actor, p_shop_id, account_email);
  end if;

  -- A record the customer creates is theirs from the start. Inserted only when missing: the copy trigger must not run on every visit.
  if not exists (select 1 from public.customers where shop_id = p_shop_id and user_id = actor) then
    insert into public.customers (shop_id, user_id, full_name, email, phone, confirmed_at)
    values (
      p_shop_id,
      actor,
      coalesce((select full_name from public.profiles where user_id = actor), split_part(account_email, '@', 1)),
      case when exists (
        select 1 from public.customers x where x.shop_id = p_shop_id and lower(x.email) = lower(account_email)
      ) then null else account_email end,
      coalesce((select phone from public.profiles where user_id = actor), nullif(btrim(meta ->> 'phone'), '')),
      clock_timestamp()
    )
    on conflict (shop_id, user_id) where user_id is not null do nothing;
  end if;

  select * into result from public.customers where shop_id = p_shop_id and user_id = actor;
  perform public.record_signup_consents(actor);

  return result;
end;
$$;

-- The account's name and phone: saved on the account (the triggers take them to confirmed records). No record is needed.
create or replace function public.update_my_profile(p_full_name text, p_phone text, p_nickname text default null)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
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

  select phone into current_phone from public.profiles where user_id = actor;
  if typed is not null then
    next_phone := public.normalize_br_phone(typed);
    if next_phone is null then
      -- A number stored before this rule, sent back unchanged, does not stop the rest of the save.
      if regexp_replace(typed, '\D', '', 'g') = '' or not exists (select 1 from public.customers c where c.user_id = actor and c.phone is not null and public.same_phone(c.phone, typed)) then
        raise exception using errcode = 'P0017', message = 'PROFILE_INVALID';
      end if;
      next_phone := current_phone;
    end if;
  end if;

  begin
    update public.profiles
    set full_name = btrim(p_full_name), nickname = nullif(btrim(p_nickname), ''), phone = next_phone, updated_at = clock_timestamp()
    where user_id = actor;
  exception when unique_violation then
    raise exception using errcode = 'P0066', message = 'PHONE_TAKEN';
  end;
end;
$$;

create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
begin
  insert into public.profiles (user_id, full_name, nickname)
  values (
    new.id,
    nullif(btrim(new.raw_user_meta_data ->> 'full_name'), ''),
    left(nullif(btrim(new.raw_user_meta_data ->> 'nickname'), ''), 30)
  )
  on conflict (user_id) do nothing;

  -- A number another account holds does not stop the signup; the person is told when they save it.
  begin
    update public.profiles set phone = public.normalize_br_phone(new.raw_user_meta_data ->> 'phone') where user_id = new.id and phone is null;
  exception when unique_violation then
    null;
  end;

  return new;
end;
$$;

-- An e-mail change skips a record whose shop already has another one with the new address (it would have failed the whole change).
create or replace function public.sync_customer_email()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
begin
  update public.customers c
  set email = new.email, updated_at = clock_timestamp()
  where c.user_id = new.id
    and not exists (select 1 from public.customers x where x.shop_id = c.shop_id and x.id <> c.id and lower(x.email) = lower(new.email));

  return new;
end;
$$;

-- A typed +55 or a number without the 9th digit is stored the same way as the account's.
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
    values (target_shop, account_id, clean_name, clean_email, clean_phone, by_professional)
    returning * into found_row;
  exception when unique_violation then
    -- A concurrent request created the same email first.
    select * into found_row from public.customers c where c.shop_id = target_shop and lower(c.email) = clean_email;
    if not found then
      raise;
    end if;
  end;

  return query select found_row.id, found_row.full_name, found_row.user_id is not null;
end;
$function$;

CREATE OR REPLACE FUNCTION public.prepare_account_deletion()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  actor uuid := auth.uid();
  actor_role text;
  my_professional uuid;
begin
  select role::text into actor_role from public.profiles where user_id = actor;
  if actor is null or coalesce(actor_role, '') not in ('customer', 'professional') then
    raise exception using errcode = '42501', message = 'FORBIDDEN';
  end if;

  select id into my_professional from public.professionals where user_id = actor;

  -- Everything is checked before anything is touched.
  if exists (
    select 1 from public.appointments a
    join public.customers c on c.id = a.customer_id and c.shop_id = a.shop_id
    where c.user_id = actor and a.status in ('scheduled', 'confirmed') and a.starts_at > clock_timestamp()
  ) or exists (
    select 1 from public.recurrence_series s
    join public.customers c on c.id = s.customer_id and c.shop_id = s.shop_id
    where c.user_id = actor and s.active
  ) or exists (
    select 1 from public.appointments a
    where a.professional_id = my_professional and a.status in ('scheduled', 'confirmed') and a.starts_at > clock_timestamp()
  ) or exists (
    select 1 from public.recurrence_series s
    join public.professional_services bs on bs.id = s.professional_service_id
    where bs.professional_id = my_professional and s.active
  ) then
    raise exception using errcode = 'P0018', message = 'ACCOUNT_DELETION_BLOCKED';
  end if;

  -- The history of those records holds their old names and phones: it goes with them.
  delete from public.customer_phone_history h
  where h.user_id = actor or h.customer_id in (select c.id from public.customers c where c.user_id = actor);

  update public.customers
  set full_name = 'Cliente removido', email = null, phone = null, user_id = null,
      anonymized_at = clock_timestamp(), active = false,
      archived_at = coalesce(archived_at, clock_timestamp()), updated_at = clock_timestamp()
  where user_id = actor;

  update public.professionals
  set name = 'Barbeiro removido', user_id = null, active = false, bio = null, avatar_url = null,
      archived_at = coalesce(archived_at, clock_timestamp()), updated_at = clock_timestamp()
  where id = my_professional;
end;
$function$;
