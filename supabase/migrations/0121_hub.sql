-- Zenc hub (0121): read-only RPCs for the bare-domain directory.
-- list_hub_shops() returns a single jsonb array (avoiding PostgREST's 1000-row limit) with strictly whitelisted columns
-- for listed shops and bookable services only. The hub never selects from shops directly.
-- list_my_recent_shops() returns the caller's listed shops with non-hidden appointments, newest first.

create or replace function public.list_hub_shops()
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', s.id,
        'slug', s.slug,
        'name', s.name,
        'categories', to_jsonb(s.categories),
        'district', s.address_district,
        'city', s.address_city,
        'state', s.address_state,
        'thumb_path', coalesce(s.cover_thumb_path, s.cover_path),
        'services', coalesce((
          select jsonb_agg(
            jsonb_build_object(
              'id', svc.id,
              'name', svc.name,
              'price_cents', svc.price_cents,
              'from', svc.price_from,
              'price_on_request', svc.price_on_request
            )
            order by svc.name, svc.id
          )
          from (
            select
              sv.id,
              sv.name,
              sv.price_on_request,
              case when sv.price_on_request then null else min(coalesce(ps.price_override_cents, sv.price_cents)) end as price_cents,
              case when sv.price_on_request then false else count(distinct coalesce(ps.price_override_cents, sv.price_cents)) > 1 end as price_from
            from public.services sv
            join public.professional_services ps
              on ps.service_id = sv.id
             and ps.shop_id = sv.shop_id
             and ps.active
            join public.professionals p
              on p.id = ps.professional_id
             and p.shop_id = ps.shop_id
             and p.active
            where sv.shop_id = s.id
              and sv.active
            group by sv.id, sv.name, sv.price_on_request
          ) as svc
        ), '[]'::jsonb)
      )
      order by s.id
    ),
    '[]'::jsonb
  )
  from public.shops s
  where public.is_shop_listed(s);
$$;

revoke all on function public.list_hub_shops() from public;
grant execute on function public.list_hub_shops() to anon, authenticated;

create or replace function public.list_my_recent_shops()
returns setof uuid
language sql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select s.id
  from public.appointments a
  join public.customers c
    on c.id = a.customer_id
   and c.shop_id = a.shop_id
  join public.shops s
    on s.id = a.shop_id
  where auth.uid() is not null
    and c.user_id = auth.uid()
    and not a.hidden_from_customer
    and public.is_shop_listed(s)
  group by s.id
  order by max(a.starts_at) desc, s.id;
$$;

revoke all on function public.list_my_recent_shops() from public, anon;
grant execute on function public.list_my_recent_shops() to authenticated;
