-- A customer may be just a name (a walk-in whose contact nobody took). The owner's customer form was the only path still refused: a professional's
-- new customers already passed through created_by_professional_id (0031). The name, e-mail and phone "not blank when present" checks and the
-- e-mail uniqueness per shop stay.
alter table public.customers drop constraint customers_contact_present;

-- With no contact to tell people apart, the app warns before creating a second customer with the same name.
create extension if not exists unaccent with schema extensions;

-- The caller's own shop only (the shop they own, else the one they work at). Case, accents and repeated spaces do not make a name different.
-- A professional sees a whole phone only for their own customers (as their search does); for the others, just enough to tell two people apart.
create function public.find_customers_by_name(target_name text)
returns table (id uuid, full_name text, phone text)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  caller_shop uuid;
  me uuid;
  needle text := lower(extensions.unaccent(regexp_replace(btrim(coalesce(target_name, '')), '\s+', ' ', 'g')));
begin
  select s.id into caller_shop from public.shops s where s.owner_user_id = auth.uid() order by s.created_at, s.id limit 1;
  if caller_shop is null then
    select p.shop_id, p.id into caller_shop, me from public.professionals p where p.user_id = auth.uid() and p.active;
  end if;
  if caller_shop is null then
    raise exception using errcode = 'P0008', message = 'BOOKING_FORBIDDEN';
  end if;
  if needle = '' then
    return;
  end if;

  return query
  select c.id, c.full_name,
    case
      when c.phone is null or me is null or c.created_by_professional_id = me
        or exists (select 1 from public.appointments a where a.customer_id = c.id and a.professional_id = me) then c.phone
      else '•••• ' || right(c.phone, 4)
    end
  from public.customers c
  where c.shop_id = caller_shop
    and c.active
    and c.anonymized_at is null
    and lower(extensions.unaccent(regexp_replace(btrim(c.full_name), '\s+', ' ', 'g'))) = needle
  order by c.created_at desc, c.id
  limit 5;
end;
$$;

revoke all on function public.find_customers_by_name(text) from public, anon;
grant execute on function public.find_customers_by_name(text) to authenticated;

-- The owner books new customers too, with the same rules as the staff (reuse by e-mail, link a confirmed account), so both share one body.
create function public.find_or_create_customer_internal(target_shop uuid, target_name text, target_email text, target_phone text, by_professional uuid)
returns table (id uuid, full_name text, has_account boolean)
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  clean_name text := nullif(btrim(target_name), '');
  clean_email text := lower(nullif(btrim(target_email), ''));
  clean_phone text := nullif(regexp_replace(coalesce(target_phone, ''), '\D', '', 'g'), '');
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
$$;
revoke all on function public.find_or_create_customer_internal(uuid, text, text, text, uuid) from public, anon, authenticated;

create or replace function public.professional_find_or_create_customer(
  target_name text,
  target_email text default null,
  target_phone text default null
)
returns table (id uuid, full_name text, has_account boolean)
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  me public.professionals%rowtype;
begin
  select * into me from public.professionals p where p.user_id = auth.uid() and p.active;
  if not found then
    raise exception using errcode = 'P0008', message = 'BOOKING_FORBIDDEN';
  end if;

  return query select * from public.find_or_create_customer_internal(me.shop_id, target_name, target_email, target_phone, me.id);
end;
$$;

create function public.owner_find_or_create_customer(
  target_shop_id uuid,
  target_name text,
  target_email text default null,
  target_phone text default null
)
returns table (id uuid, full_name text, has_account boolean)
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
begin
  if not public.is_shop_owner(target_shop_id) then
    raise exception using errcode = 'P0008', message = 'BOOKING_FORBIDDEN';
  end if;

  return query select * from public.find_or_create_customer_internal(target_shop_id, target_name, target_email, target_phone, null);
end;
$$;
revoke all on function public.owner_find_or_create_customer(uuid, text, text, text) from public, anon;
grant execute on function public.owner_find_or_create_customer(uuid, text, text, text) to authenticated;
