-- "Remover acesso" also deactivates the professional: an active chair that nobody can sign in to made no sense. The deactivation is
-- the same one "Desativar" writes (active + archived_at), so its rules apply: nothing already booked is cancelled, history and revenue
-- stay, a salary stops (0099 trigger), and the owner can reactivate and invite again later. Otherwise the 0105 definition.
create or replace function public.remove_staff_access(p_professional_id uuid)
returns void language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  shop uuid := public.require_partner_shop();
  target uuid;
begin
  select user_id into target from public.professionals where id = p_professional_id and shop_id = shop for update;
  if target is null then
    raise exception using errcode = 'P0062', message = 'TEAM_INVITE_INVALID';
  end if;
  if exists (select 1 from public.shop_members where user_id = target) then
    raise exception using errcode = 'P0061', message = 'TEAM_ALREADY_MEMBER';
  end if;
  update public.professionals
  set user_id = null, invited_at = null, active = false, archived_at = coalesce(archived_at, now()), updated_at = now()
  where id = p_professional_id;
  update public.profiles set role = 'customer' where user_id = target;
  insert into public.shop_member_events (shop_id, actor_user_id, target_user_id, action) values (shop, auth.uid(), target, 'removed');
end;
$$;
