-- One account can have both sides (a customer who became staff), so deletion handles whatever the account has, not what its role says.
create or replace function public.prepare_account_deletion()
returns void
language plpgsql security definer set search_path = pg_catalog, public, pg_temp
as $$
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
$$;

-- Whoever sold or closed a package could not delete their account. The package stays; the name of who did it goes.
alter table public.customer_packages
  drop constraint customer_packages_sold_by_user_id_fkey,
  add constraint customer_packages_sold_by_user_id_fkey foreign key (sold_by_user_id) references auth.users (id) on delete set null,
  drop constraint customer_packages_ended_by_fkey,
  add constraint customer_packages_ended_by_fkey foreign key (ended_by) references auth.users (id) on delete set null;
