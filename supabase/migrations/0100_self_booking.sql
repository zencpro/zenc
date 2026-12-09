-- A business can turn customer self-booking off. Default on: nothing changes for who does not touch it.
alter table public.shops add column self_booking_enabled boolean not null default true;
grant select (self_booking_enabled) on public.shops to anon, authenticated;
grant update (self_booking_enabled) on public.shops to authenticated;

-- Refuses only what the CUSTOMER does: a new booking (source 'customer', which only they can create: single service, package visit and
-- package request), moving their own appointment, and a plan request. Cancelling and everything the business does keep working.
-- A trigger, so no booking function has to be redefined and any later customer path is covered.
create function public.enforce_self_booking() returns trigger
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
begin
  if tg_table_name = 'appointments' then
    if tg_op = 'INSERT' then
      if new.source <> 'customer' then
        return new;
      end if;
    elsif new.starts_at = old.starts_at
      or public.is_shop_owner(new.shop_id)
      or public.is_own_professional(new.professional_id)
      or not exists (select 1 from public.customers c where c.id = new.customer_id and c.user_id = auth.uid())
    then
      return new;
    end if;
  end if;

  if exists (select 1 from public.shops s where s.id = new.shop_id and not s.self_booking_enabled) then
    raise exception using errcode = 'P0057', message = 'SELF_BOOKING_OFF';
  end if;

  return new;
end;
$$;
revoke all on function public.enforce_self_booking() from public, anon, authenticated;

create trigger appointments_self_booking before insert or update of starts_at on public.appointments
  for each row execute function public.enforce_self_booking();
create trigger recurrence_requests_self_booking before insert on public.recurrence_requests
  for each row execute function public.enforce_self_booking();
