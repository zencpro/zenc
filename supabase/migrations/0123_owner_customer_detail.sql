-- Owner customer record (all professionals, never reads private notes or account profiles)
-- and rename the deleted-professional label so it fits every kind of business.

create or replace function public.get_owner_customer(target_customer_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $function$
declare
  cust public.customers%rowtype;
begin
  select * into cust from public.customers where id = target_customer_id;
  if not found or auth.uid() is null or not coalesce(public.is_shop_owner(cust.shop_id), false) then
    raise exception using errcode = 'P0007', message = 'CUSTOMER_UNAVAILABLE';
  end if;

  return jsonb_build_object(
    'customer', jsonb_build_object(
      'id', cust.id,
      'full_name', cust.full_name,
      'phone', cust.phone,
      'email', cust.email,
      'has_account', cust.user_id is not null,
      'avatar_path', cust.avatar_path,
      'active', cust.active,
      'archived_at', cust.archived_at,
      'confirmed_at', cust.confirmed_at,
      'anonymized_at', cust.anonymized_at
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
          where f.shop_id = cust.shop_id and f.customer_id = cust.id and f.status = 'completed'
          group by f.service_name_snapshot
          order by count(*) desc, f.service_name_snapshot
          limit 1
        )
      )
      from public.appointments a
      where a.shop_id = cust.shop_id and a.customer_id = cust.id
    ),
    'history', coalesce((
      select jsonb_agg(to_jsonb(h) order by h.starts_at desc, h.id desc)
      from (
        select a.id, a.starts_at, a.service_name_snapshot as service_name, a.status, pr.name as professional_name
        from public.appointments a
        join public.professionals pr on pr.id = a.professional_id and pr.shop_id = a.shop_id
        where a.shop_id = cust.shop_id and a.customer_id = cust.id
        order by a.starts_at desc, a.id desc
        limit 20
      ) h
    ), '[]'::jsonb)
  );
end;
$function$;

revoke all on function public.get_owner_customer(uuid) from public, anon;
grant execute on function public.get_owner_customer(uuid) to authenticated;

-- Same definition as 0117_customer_links.sql; only the deleted-professional label changes.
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
  rec public.customers%rowtype;
  anonymous uuid;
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
      -- What the business booked on a number-only join nobody proved cannot be cancelled by the account: it does not block.
      and (public.booked_by_account(a.id) or not public.link_restricted(c.id))
  ) or exists (
    select 1 from public.recurrence_series s
    join public.customers c on c.id = s.customer_id and c.shop_id = s.shop_id
    where c.user_id = actor and s.active
      and (exists (select 1 from public.recurrence_requests r where r.series_id = s.id) or not public.link_restricted(c.id))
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

  -- A join never confirmed: the business keeps its own record as it typed it; what the account booked goes anonymous.
  for rec in select c.* from public.customers c where c.user_id = actor and public.record_private(c.id) for update loop
    if public.has_own_activity(rec.id, actor) then
      update public.customers set user_id = null where id = rec.id;
      insert into public.customers (shop_id, full_name, active, anonymized_at, archived_at)
      values (rec.shop_id, 'Cliente removido', false, clock_timestamp(), clock_timestamp()) returning id into anonymous;
      perform public.move_own_items(rec.id, anonymous, actor);
    else
      update public.customers set user_id = null where id = rec.id;
    end if;
    update public.customer_links set ended_at = clock_timestamp(), ended_reason = 'account_deleted' where customer_id = rec.id and ended_at is null;
    update public.appointments set hidden_from_customer = false where customer_id = rec.id;
    update public.customer_packages set hidden_from_customer = false where customer_id = rec.id;
  end loop;
  -- What a business typed about this person goes with a confirmed record too (a refusal keeps only the number, which blocks).
  update public.customer_links set typed_name = null, typed_email = null, typed_phone = case when ended_reason = 'refused' then typed_phone end
  where customer_id in (select c.id from public.customers c where c.user_id = actor);

  -- The history of those records holds their old names and phones: it goes with them.
  delete from public.customer_phone_history h
  where h.user_id = actor or h.customer_id in (select c.id from public.customers c where c.user_id = actor);

  update public.customers
  set full_name = 'Cliente removido', email = null, phone = null, user_id = null,
      anonymized_at = clock_timestamp(), active = false,
      archived_at = coalesce(archived_at, clock_timestamp()), updated_at = clock_timestamp()
  where user_id = actor;

  update public.professionals
  set name = 'Profissional removido', user_id = null, active = false, bio = null, avatar_url = null,
      archived_at = coalesce(archived_at, clock_timestamp()), updated_at = clock_timestamp()
  where id = my_professional;
end;
$function$;

revoke all on function public.prepare_account_deletion() from public, anon;
grant execute on function public.prepare_account_deletion() to authenticated;

-- Rename stored rows after the writer already emits the new label.
update public.professionals
set name = 'Profissional removido'
where name = 'Barbeiro removido';
