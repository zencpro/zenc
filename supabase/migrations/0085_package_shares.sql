-- The exact split of a package total across its items. Weight = normal price x quantity (the quantity alone when every price is 0);
-- items are ordered by service name, then id; every item but the last gets floor(total x weight / sum of weights) and the last takes the
-- rest, so the shares sum to the total to the cent. unit_share_cents is the floor per unit (for display; bookings compute the exact
-- price of each unit from what is already booked, see package_item_price). Mirrored in TypeScript for the form preview (src/features/packages/shares.ts).
create function public.package_item_totals(p_total integer, p_items jsonb)
returns table (service_id uuid, quantity integer, item_total_cents integer, unit_share_cents integer)
language plpgsql
immutable
set search_path = pg_catalog, public, pg_temp
as $$
begin
  if p_total is null or p_total < 0 or p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception using errcode = 'P0047', message = 'PACKAGE_INVALID';
  end if;

  return query
  with items as (
    select (e ->> 'service_id')::uuid as sid, coalesce(e ->> 'name', '') as nm, (e ->> 'price_cents')::bigint as price, (e ->> 'quantity')::integer as qty
    from jsonb_array_elements(p_items) e
  ), weighted as (
    select i.sid, i.nm, i.qty,
      case when (select bool_and(x.price = 0) from items x) then i.qty::bigint else i.price * i.qty end as weight,
      row_number() over (order by i.nm, i.sid) as rn,
      count(*) over () as n
    from items i
  ), parts as (
    select w.*, sum(w.weight) over () as total_weight from weighted w
  ), floors as (
    -- sum() of a bigint is numeric: the cast keeps the division an integer floor (a numeric division would round half up).
    select p.sid, p.qty, p.nm, p.rn, p.n,
      case when p.rn < p.n then (p_total::bigint * p.weight / p.total_weight::bigint)::integer end as floor_total
    from parts p
  ), settled as (
    select f.sid, f.qty, f.rn,
      coalesce(f.floor_total, p_total - (select coalesce(sum(g.floor_total), 0) from floors g)::integer) as total_cents
    from floors f
  )
  select s.sid, s.qty, s.total_cents, (s.total_cents / s.qty)::integer
  from settled s
  order by s.rn;
end;
$$;

revoke all on function public.package_item_totals(integer, jsonb) from public, anon, authenticated;
