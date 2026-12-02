-- The shop report split by type: each day also says how much came from single services and how much from plan visits (and how many), so the app
-- can show where the money comes from; each professional also says how much of their share comes from package visits. Same signature, security and
-- keys as 0090 (gross_cents = single_cents + plan_cents; package visits stay out of all the revenue keys, a package counts once on its paid date in "packages").
create or replace function public.get_shop_report(period_start date, period_end date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  sh public.shops%rowtype;
  range_start timestamptz;
  range_end timestamptz;
  period_days integer;
begin
  select * into sh from public.shops where owner_user_id = auth.uid() order by created_at, id limit 1;
  if not found then
    raise exception using errcode = 'P0029', message = 'REPORT_FORBIDDEN';
  end if;
  if period_end < period_start or period_end - period_start > 91 then
    raise exception using errcode = 'P0022', message = 'EARNINGS_INVALID_RANGE';
  end if;

  period_days := period_end - period_start + 1;
  range_start := period_start::timestamp at time zone sh.timezone;
  range_end := (period_end + 1)::timestamp at time zone sh.timezone;

  return jsonb_build_object(
    'days', coalesce((
      select jsonb_agg(to_jsonb(d) order by d."date")
      from (
        select
          (a.starts_at at time zone sh.timezone)::date as "date",
          (count(*) filter (where a.status = 'completed'))::int as completed,
          -- Package appointments are not service revenue: the package total counts on its paid date (the "packages" key below).
          coalesce(sum(a.service_price_cents_snapshot) filter (where a.status = 'completed' and a.customer_package_item_id is null), 0)::int as gross_cents,
          coalesce(sum(a.service_price_cents_snapshot) filter (where a.status = 'completed' and a.customer_package_item_id is null and a.source <> 'recurrence'), 0)::int as single_cents,
          coalesce(sum(a.service_price_cents_snapshot) filter (where a.status = 'completed' and a.customer_package_item_id is null and a.source = 'recurrence'), 0)::int as plan_cents,
          (count(*) filter (where a.status = 'completed' and a.customer_package_item_id is null and a.source <> 'recurrence'))::int as single_completed,
          (count(*) filter (where a.status = 'completed' and a.customer_package_item_id is null and a.source = 'recurrence'))::int as plan_completed,
          (count(*) filter (where a.status = 'cancelled'))::int as cancelled,
          (count(*) filter (where a.status = 'no_show'))::int as no_show,
          (count(*) filter (where a.status in ('scheduled', 'confirmed')))::int as upcoming
        from public.appointments a
        where a.shop_id = sh.id and a.starts_at >= range_start and a.starts_at < range_end
        group by 1
      ) d
    ), '[]'::jsonb),
    'professionals', coalesce((
      select jsonb_agg(to_jsonb(b) order by b.gross_cents desc, b.name)
      from (
        select
          br.id as professional_id,
          br.name,
          br.compensation_type::text as compensation_type,
          (count(a.id) filter (where a.status = 'completed'))::int as completed,
          coalesce(sum(a.service_price_cents_snapshot) filter (where a.status = 'completed'), 0)::int as gross_cents,
          (case
            when br.compensation_type = 'commission'
              then round(coalesce(sum(a.service_price_cents_snapshot * public.commission_percent_at(br.id, a.starts_at)) filter (where a.status = 'completed'), 0) / 100)
            else coalesce(sum(a.service_price_cents_snapshot) filter (where a.status = 'completed'), 0)
          end)::int as professional_share_cents,
          -- The part of that share that comes from package visits: a package is revenue on its paid date, but each visit is paid out when it happens.
          (case
            when br.compensation_type = 'commission'
              then round(coalesce(sum(a.service_price_cents_snapshot * public.commission_percent_at(br.id, a.starts_at)) filter (where a.status = 'completed' and a.customer_package_item_id is not null), 0) / 100)
            else coalesce(sum(a.service_price_cents_snapshot) filter (where a.status = 'completed' and a.customer_package_item_id is not null), 0)
          end)::int as package_share_cents,
          (case
            when br.compensation_type = 'chair_rental'
              then round(br.chair_rental_amount_cents::numeric * period_days / (case when br.chair_rental_frequency = 'weekly' then 7 else 30 end))
            else 0
          end)::int as rent_estimate_cents,
          coalesce((
            select sum(p.amount_cents) from public.chair_rent_payments p
            where p.professional_id = br.id and p.paid_on between period_start and period_end
          ), 0)::int as rent_paid_cents
        from public.professionals br
        left join public.appointments a
          on a.professional_id = br.id and a.starts_at >= range_start and a.starts_at < range_end
        where br.shop_id = sh.id
        group by br.id
        having br.active or count(a.id) > 0
      ) b
    ), '[]'::jsonb),
    'services', coalesce((
      select jsonb_agg(to_jsonb(s) order by s.gross_cents desc, s.name)
      from (
        select
          a.service_id,
          a.service_name_snapshot as name,
          count(*)::int as completed,
          sum(a.service_price_cents_snapshot)::int as gross_cents
        from public.appointments a
        where a.shop_id = sh.id and a.status = 'completed' and a.customer_package_item_id is null and a.starts_at >= range_start and a.starts_at < range_end
        group by a.service_id, a.service_name_snapshot
      ) s
    ), '[]'::jsonb),
    'packages', (
      select jsonb_build_object(
        'count', count(*)::int,
        'paid_cents', coalesce(sum(cp.price_cents), 0)::int,
        'items', coalesce(jsonb_agg(jsonb_build_object('id', cp.id, 'name', cp.name, 'customer_name', c.full_name, 'price_cents', cp.price_cents, 'paid_at', cp.paid_at, 'paid_on', (cp.paid_at at time zone sh.timezone)::date) order by cp.paid_at, cp.id), '[]'::jsonb)
      )
      from public.customer_packages cp
      join public.customers c on c.id = cp.customer_id and c.shop_id = cp.shop_id
      where cp.shop_id = sh.id and cp.paid_at is not null
        and (cp.paid_at at time zone sh.timezone)::date between period_start and period_end
    )
  );
end;
$function$;
