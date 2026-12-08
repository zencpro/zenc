-- A customer may be just a name (a walk-in whose contact nobody took). The owner's customer form was the only path still refused: a professional's
-- new customers already passed through created_by_professional_id (0031). The name, e-mail and phone "not blank when present" checks and the
-- e-mail uniqueness per shop stay.
alter table public.customers drop constraint customers_contact_present;

-- With no contact to tell people apart, the app warns before creating a second customer with the same name.
create extension if not exists unaccent with schema extensions;

-- The caller's own shop only (the shop they own, else the one they work at). Case, accents and repeated spaces do not make a name different.
create function public.find_customers_by_name(target_name text)
returns table (id uuid, full_name text, phone text)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  caller_shop uuid;
  needle text := lower(extensions.unaccent(regexp_replace(btrim(coalesce(target_name, '')), '\s+', ' ', 'g')));
begin
  select s.id into caller_shop from public.shops s where s.owner_user_id = auth.uid() order by s.created_at, s.id limit 1;
  if caller_shop is null then
    select p.shop_id into caller_shop from public.professionals p where p.user_id = auth.uid() and p.active;
  end if;
  if caller_shop is null then
    raise exception using errcode = 'P0008', message = 'BOOKING_FORBIDDEN';
  end if;
  if needle = '' then
    return;
  end if;

  return query
  select c.id, c.full_name, c.phone
  from public.customers c
  where c.shop_id = caller_shop
    and c.active
    and c.anonymized_at is null
    and lower(extensions.unaccent(regexp_replace(btrim(c.full_name), '\s+', ' ', 'g'))) = needle
  order by c.created_at, c.id;
end;
$$;

revoke all on function public.find_customers_by_name(text) from public, anon;
grant execute on function public.find_customers_by_name(text) to authenticated;
