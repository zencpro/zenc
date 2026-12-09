-- A new professional works when the business is open, instead of having no hours at all (and so no free times). It is a copy made once, when the
-- row is created, in every way one is created (the owner's "Novo profissional", "também atendo", another partner, a partner who steps down):
-- later changes of the business hours do not reach professionals that exist, and a business with no hours copies nothing.

create function public.copy_shop_hours_to_professional()
returns trigger language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
begin
  insert into public.working_periods (shop_id, professional_id, weekday, start_time, end_time)
  select h.shop_id, new.id, h.weekday, h.start_time, h.end_time from public.shop_hours h where h.shop_id = new.shop_id
  on conflict do nothing;

  return new;
end;
$$;

create trigger professionals_default_hours after insert on public.professionals
for each row execute function public.copy_shop_hours_to_professional();

-- Every professional that exists and has no hours at all gets the business's; one that has any is left alone. Returns how many got them.
create function public.backfill_professional_default_hours()
returns integer language sql security definer set search_path = pg_catalog, public, pg_temp as $$
  with given as (
    insert into public.working_periods (shop_id, professional_id, weekday, start_time, end_time)
    select p.shop_id, p.id, h.weekday, h.start_time, h.end_time
    from public.professionals p join public.shop_hours h on h.shop_id = p.shop_id
    where not exists (select 1 from public.working_periods w where w.professional_id = p.id)
    on conflict do nothing
    returning professional_id
  )
  select count(distinct professional_id)::int from given;
$$;

revoke all on function public.copy_shop_hours_to_professional(), public.backfill_professional_default_hours() from public, anon, authenticated;

select public.backfill_professional_default_hours();
