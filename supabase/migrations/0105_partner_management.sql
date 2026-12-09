-- Partners are equal: any of them invites, promotes, demotes or removes. A business always keeps one who has signed in.

-- The one place a membership ends, so the last-partner guard exists once. The primary pointer moves with it.
create function public.drop_partner(p_shop uuid, p_user uuid)
returns void language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare next_primary uuid;
begin
  -- Locks the business so two partners cannot remove each other at the same time.
  perform 1 from public.shops where id = p_shop for update;
  if not exists (select 1 from public.shop_members where shop_id = p_shop and user_id = p_user) then
    raise exception using errcode = 'P0062', message = 'TEAM_INVITE_INVALID';
  end if;
  select m.user_id into next_primary
  from public.shop_members m join auth.users u on u.id = m.user_id
  where m.shop_id = p_shop and m.user_id <> p_user and u.last_sign_in_at is not null
  order by m.created_at, m.user_id limit 1;
  if next_primary is null then
    raise exception using errcode = 'P0064', message = 'TEAM_LAST_PARTNER';
  end if;
  update public.shops set owner_user_id = next_primary where id = p_shop and owner_user_id = p_user;
  delete from public.shop_members where shop_id = p_shop and user_id = p_user;
end;
$$;

-- Ends someone's partnership altogether: a plain account again. A professional record stays, without the account.
create function public.expel_partner(p_shop uuid, p_user uuid, p_action text)
returns void language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
begin
  perform public.drop_partner(p_shop, p_user);
  update public.professionals set user_id = null, updated_at = now() where shop_id = p_shop and user_id = p_user;
  update public.profiles set role = 'customer' where user_id = p_user;
  insert into public.shop_member_events (shop_id, actor_user_id, target_user_id, action, role) values (p_shop, auth.uid(), p_user, p_action, 'partner');
end;
$$;
revoke all on function public.drop_partner(uuid, uuid), public.expel_partner(uuid, uuid, text) from public, anon, authenticated;

create function public.list_shop_partners()
returns table (user_id uuid, full_name text, email text, signed_in boolean, is_me boolean)
language plpgsql stable security definer set search_path = pg_catalog, public, pg_temp as $$
#variable_conflict use_column
declare shop uuid := public.require_partner_shop();
begin
  return query
  select m.user_id, coalesce(nullif(btrim(p.full_name), ''), u.email::text), u.email::text, u.last_sign_in_at is not null, m.user_id = auth.uid()
  from public.shop_members m join auth.users u on u.id = m.user_id join public.profiles p on p.user_id = m.user_id
  where m.shop_id = shop
  order by m.created_at, m.user_id;
end;
$$;

create function public.promote_professional_to_partner(p_professional_id uuid)
returns void language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  shop uuid := public.require_partner_shop();
  target uuid;
begin
  select user_id into target from public.professionals where id = p_professional_id and shop_id = shop and active and archived_at is null;
  if target is null then
    raise exception using errcode = 'P0062', message = 'TEAM_INVITE_INVALID';
  end if;
  if exists (select 1 from public.shop_members where user_id = target) then
    raise exception using errcode = 'P0061', message = 'TEAM_ALREADY_MEMBER';
  end if;
  insert into public.shop_members (shop_id, user_id, invited_by) values (shop, target, auth.uid());
  update public.profiles set role = 'owner' where user_id = target;
  insert into public.shop_member_events (shop_id, actor_user_id, target_user_id, action, role) values (shop, auth.uid(), target, 'promoted', 'partner');
end;
$$;

-- Back to staff: they keep (or get) a professional of their own.
create function public.demote_partner(p_user_id uuid)
returns void language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare shop uuid := public.require_partner_shop();
begin
  perform public.drop_partner(shop, p_user_id);
  update public.professionals set active = true, archived_at = null, updated_at = now() where shop_id = shop and user_id = p_user_id;
  if not found then
    insert into public.professionals (shop_id, user_id, name)
    select shop, p.user_id, coalesce(nullif(btrim(p.full_name), ''), split_part(u.email, '@', 1))
    from public.profiles p join auth.users u on u.id = p.user_id where p.user_id = p_user_id;
  end if;
  update public.profiles set role = 'professional' where user_id = p_user_id;
  insert into public.shop_member_events (shop_id, actor_user_id, target_user_id, action, role) values (shop, auth.uid(), p_user_id, 'demoted', 'partner');
end;
$$;

create function public.remove_partner(p_user_id uuid)
returns void language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
begin
  perform public.expel_partner(public.require_partner_shop(), p_user_id, 'removed');
end;
$$;

create function public.leave_business()
returns void language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
begin
  perform public.expel_partner(public.require_partner_shop(), auth.uid(), 'left');
end;
$$;

create function public.remove_staff_access(p_professional_id uuid)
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
  update public.professionals set user_id = null, invited_at = null, updated_at = now() where id = p_professional_id;
  update public.profiles set role = 'customer' where user_id = target;
  insert into public.shop_member_events (shop_id, actor_user_id, target_user_id, action) values (shop, auth.uid(), target, 'removed');
end;
$$;

revoke all on function public.list_shop_partners(), public.promote_professional_to_partner(uuid), public.demote_partner(uuid),
  public.remove_partner(uuid), public.leave_business(), public.remove_staff_access(uuid) from public, anon;
grant execute on function public.list_shop_partners(), public.promote_professional_to_partner(uuid), public.demote_partner(uuid),
  public.remove_partner(uuid), public.leave_business(), public.remove_staff_access(uuid) to authenticated;

-- invite-professional creates the membership of a partner invited by e-mail, and looks partners up to resend or cancel.
grant select, insert on public.shop_members to service_role;
