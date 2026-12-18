-- Rollback of 0116 (Zenc-wide screens). Code first (the new app calls list_customer_packages without a business), then this.
-- Loses only the "phone taken at signup" mark. Run with psql -v ON_ERROR_STOP=1.
begin;

drop function public.list_customer_packages(uuid, public.package_status, uuid);
drop function public.list_my_recurrence_requests(uuid);

create or replace function public.list_customer_packages(p_shop_id uuid, p_status public.package_status default null, p_customer_id uuid default null)
returns table (
  id uuid, customer_id uuid, customer_name text, package_id uuid, name text, price_cents integer, status public.package_status,
  paid_at timestamptz, activated_at timestamptz, expires_on date, no_show_count integer, remaining_total integer, total_units integer, items jsonb
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  staff boolean := public.is_shop_owner(p_shop_id) or public.is_shop_professional(p_shop_id);
begin
  if auth.uid() is null then
    return;
  end if;

  return query
  select cp.id, cp.customer_id, c.full_name, cp.package_id, cp.name, cp.price_cents, cp.status,
    -- Payment is the business's information: a customer's own list never carries it.
    case when staff then cp.paid_at end,
    cp.activated_at, cp.expires_on,
    (select count(*)::integer from public.appointments a join public.customer_package_items i on i.id = a.customer_package_item_id
      where i.customer_package_id = cp.id and a.status = 'no_show'),
    (select coalesce(sum(i.quantity), 0)::integer from public.customer_package_items i where i.customer_package_id = cp.id)
      - (select count(*)::integer from public.appointments a join public.customer_package_items i on i.id = a.customer_package_item_id
         where i.customer_package_id = cp.id and a.status in ('scheduled', 'confirmed', 'completed')),
    (select coalesce(sum(i.quantity), 0)::integer from public.customer_package_items i where i.customer_package_id = cp.id),
    public.package_items_progress(cp.id)
  from public.customer_packages cp
  join public.customers c on c.id = cp.customer_id and c.shop_id = cp.shop_id
  where cp.shop_id = p_shop_id
    and public.can_view_customer_package(cp.shop_id, cp.customer_id)
    and (p_status is null or cp.status = p_status)
    and (p_customer_id is null or cp.customer_id = p_customer_id)
  order by cp.created_at desc, cp.id;
end;
$$;

create or replace function public.get_customer_package(target_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  cp public.customer_packages%rowtype;
  staff boolean;
begin
  select * into cp from public.customer_packages where id = target_id;
  if not found or not public.can_view_customer_package(cp.shop_id, cp.customer_id) then
    raise exception using errcode = 'P0048', message = 'PACKAGE_NOT_AVAILABLE';
  end if;
  staff := public.is_shop_owner(cp.shop_id) or public.is_shop_professional(cp.shop_id);

  return jsonb_build_object(
    'id', cp.id, 'customer_id', cp.customer_id,
    'customer_name', (select c.full_name from public.customers c where c.id = cp.customer_id and c.shop_id = cp.shop_id),
    'package_id', cp.package_id, 'name', cp.name, 'price_cents', cp.price_cents, 'status', cp.status,
    'paid_at', case when staff then cp.paid_at end,
    'activated_at', cp.activated_at, 'expires_on', cp.expires_on, 'validity_days', cp.validity_days,
    'items', public.package_items_progress(cp.id),
    'appointments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', a.id, 'starts_at', a.starts_at, 'status', a.status, 'service_id', a.service_id, 'service_name', a.service_name_snapshot,
        'professional_id', a.professional_id, 'professional_name', pr.name, 'price_cents', a.service_price_cents_snapshot
      ) order by a.starts_at, a.id)
      from public.appointments a
      join public.customer_package_items i on i.id = a.customer_package_item_id
      join public.professionals pr on pr.id = a.professional_id and pr.shop_id = a.shop_id
      where i.customer_package_id = cp.id
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.list_my_recurrence_requests(p_shop_id uuid default null)
returns table (
  id uuid, status public.recurrence_request_status, interval_weeks smallint, local_start_date date, local_start_time time,
  professional_name text, service_name text, recurrence_cents integer,
  series_id uuid, series_active boolean, series_ended_at timestamptz, plan_name text, cancel_requested_at timestamptz
)
language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
  select r.id, r.status, r.interval_weeks, r.local_start_date, r.local_start_time, b.name, s.name,
         (select p.price_cents from public.service_recurrence_prices p where p.service_id = s.id and p.interval_weeks = r.interval_weeks),
         r.series_id, rs.active, rs.ended_at,
         (select pl.name from public.recurrence_plans pl where pl.service_id = s.id and pl.interval_weeks = r.interval_weeks order by pl.active desc, pl.created_at desc limit 1),
         rs.cancel_requested_at
  from public.recurrence_requests r
  join public.customers c on c.id = r.customer_id and c.user_id = auth.uid()
  join public.professionals b on b.id = r.professional_id
  join public.professional_services bs on bs.id = r.professional_service_id
  join public.services s on s.id = bs.service_id
  left join public.recurrence_series rs on rs.id = r.series_id
  where p_shop_id is null or r.shop_id = p_shop_id
  order by r.created_at desc limit 20;
$$;

create or replace function public.list_active_packages(p_shop_id uuid)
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

revoke all on function public.list_customer_packages(uuid, public.package_status, uuid) from public, anon;
grant execute on function public.list_customer_packages(uuid, public.package_status, uuid) to authenticated;
revoke all on function public.list_my_recurrence_requests(uuid) from public, anon;
grant execute on function public.list_my_recurrence_requests(uuid) to authenticated;

alter table public.profiles drop column phone_taken;
delete from supabase_migrations.schema_migrations where version = '0116';

commit;
