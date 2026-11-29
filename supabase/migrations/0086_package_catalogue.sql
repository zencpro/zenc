-- Package catalogue: the owner defines packages; staff and customers of the shop read the active ones. All through functions (the tables have no
-- client privileges), like the recurrence plans.

-- Internal role checks (never granted to clients).
create function public.is_shop_professional(p_shop_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select exists (
    select 1 from public.professionals b
    where b.shop_id = p_shop_id and b.user_id = auth.uid() and b.active
  );
$$;

create function public.is_shop_customer(p_shop_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select exists (
    select 1 from public.customers c
    where c.shop_id = p_shop_id and c.user_id = auth.uid() and c.active
  );
$$;

revoke all on function public.is_shop_professional(uuid), public.is_shop_customer(uuid) from public, anon, authenticated;

create function public.save_package(
  target_package_id uuid,
  target_shop_id uuid,
  target_name text,
  target_description text,
  target_price_cents integer,
  target_validity_days integer,
  target_items jsonb,
  target_active boolean default true
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  saved_id uuid := target_package_id;
  item_count integer;
  valid_count integer;
begin
  if not public.is_shop_owner(target_shop_id) then
    raise exception using errcode = 'P0010', message = 'APPOINTMENT_FORBIDDEN';
  end if;

  if target_package_id is not null and not exists (select 1 from public.packages where id = target_package_id and shop_id = target_shop_id) then
    raise exception using errcode = 'P0010', message = 'APPOINTMENT_FORBIDDEN';
  end if;

  if target_name is null or btrim(target_name) = '' or char_length(btrim(target_name)) > 60
    or (target_description is not null and char_length(target_description) > 300)
    or target_price_cents is null or target_price_cents < 0
    or (target_validity_days is not null and target_validity_days not between 1 and 730)
    or target_items is null or jsonb_typeof(target_items) <> 'array' or jsonb_array_length(target_items) = 0
  then
    raise exception using errcode = 'P0047', message = 'PACKAGE_INVALID';
  end if;

  -- Every item: an active service of this shop, a quantity of 1 to 50, no repeated service.
  select count(*) into item_count from jsonb_array_elements(target_items);
  select count(distinct e ->> 'service_id') into valid_count from jsonb_array_elements(target_items) e;
  if valid_count <> item_count then
    raise exception using errcode = 'P0047', message = 'PACKAGE_INVALID';
  end if;
  select count(*) into valid_count
  from jsonb_array_elements(target_items) e
  where (e ->> 'quantity') ~ '^[0-9]{1,3}$' and (e ->> 'quantity')::integer between 1 and 50
    and exists (select 1 from public.services s where s.id::text = e ->> 'service_id' and s.shop_id = target_shop_id and s.active and s.archived_at is null);
  if valid_count <> item_count then
    raise exception using errcode = 'P0047', message = 'PACKAGE_INVALID';
  end if;

  if saved_id is null then
    insert into public.packages (shop_id, name, description, price_cents, validity_days, active)
    values (target_shop_id, btrim(target_name), nullif(btrim(target_description), ''), target_price_cents, target_validity_days, coalesce(target_active, true))
    returning id into saved_id;
  else
    update public.packages
    set name = btrim(target_name), description = nullif(btrim(target_description), ''), price_cents = target_price_cents,
        validity_days = target_validity_days, active = coalesce(target_active, true), updated_at = clock_timestamp()
    where id = saved_id and shop_id = target_shop_id;
    delete from public.package_items where package_id = saved_id;
  end if;

  insert into public.package_items (package_id, shop_id, service_id, quantity)
  select saved_id, target_shop_id, (e ->> 'service_id')::uuid, (e ->> 'quantity')::integer
  from jsonb_array_elements(target_items) e;

  return saved_id;
end;
$$;

create function public.set_package_active(target_package_id uuid, target_active boolean)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  owner_shop uuid;
begin
  select shop_id into owner_shop from public.packages where id = target_package_id;
  if owner_shop is null or not public.is_shop_owner(owner_shop) then
    raise exception using errcode = 'P0010', message = 'APPOINTMENT_FORBIDDEN';
  end if;

  update public.packages set active = coalesce(target_active, false), updated_at = clock_timestamp() where id = target_package_id;
end;
$$;

create function public.list_packages(target_shop_id uuid)
returns table (id uuid, name text, description text, price_cents integer, validity_days integer, active boolean, normal_cents integer, items jsonb)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
begin
  if not public.is_shop_owner(target_shop_id) then
    raise exception using errcode = 'P0010', message = 'APPOINTMENT_FORBIDDEN';
  end if;

  return query
  select p.id, p.name, p.description, p.price_cents, p.validity_days, p.active,
    coalesce(sum(s.price_cents * i.quantity), 0)::integer,
    coalesce(jsonb_agg(jsonb_build_object('service_id', s.id, 'service_name', s.name, 'quantity', i.quantity, 'price_cents', s.price_cents) order by s.name, s.id) filter (where s.id is not null), '[]'::jsonb)
  from public.packages p
  left join public.package_items i on i.package_id = p.id
  left join public.services s on s.id = i.service_id and s.shop_id = p.shop_id
  where p.shop_id = target_shop_id
  group by p.id
  order by p.active desc, p.name, p.id;
end;
$$;

-- The packages a business offers: visible to the shop's owner, its active professionals and its customers; nothing (not an error) to anyone else.
create function public.list_active_packages(p_shop_id uuid)
returns table (id uuid, name text, description text, price_cents integer, validity_days integer, active boolean, normal_cents integer, items jsonb)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
begin
  if auth.uid() is null or not (public.is_shop_owner(p_shop_id) or public.is_shop_professional(p_shop_id) or public.is_shop_customer(p_shop_id)) then
    return;
  end if;

  return query
  select p.id, p.name, p.description, p.price_cents, p.validity_days, p.active,
    coalesce(sum(s.price_cents * i.quantity), 0)::integer,
    jsonb_agg(jsonb_build_object('service_id', s.id, 'service_name', s.name, 'quantity', i.quantity, 'price_cents', s.price_cents) order by s.name, s.id)
  from public.packages p
  join public.package_items i on i.package_id = p.id
  join public.services s on s.id = i.service_id and s.shop_id = p.shop_id
  where p.shop_id = p_shop_id and p.active
  group by p.id
  having bool_and(s.active and s.archived_at is null)
  order by p.name, p.id;
end;
$$;

revoke all on function public.save_package(uuid, uuid, text, text, integer, integer, jsonb, boolean), public.set_package_active(uuid, boolean),
  public.list_packages(uuid), public.list_active_packages(uuid) from public, anon;
grant execute on function public.save_package(uuid, uuid, text, text, integer, integer, jsonb, boolean), public.set_package_active(uuid, boolean),
  public.list_packages(uuid), public.list_active_packages(uuid) to authenticated;
