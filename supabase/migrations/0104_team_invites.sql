-- Invites for people who already have a Zenc account. An unknown e-mail keeps the GoTrue invite of the invite-professional function.
-- Spec: 2026-12-06-shop-partners-design.md.

create table public.team_invites (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops (id) on delete cascade,
  invitee_user_id uuid not null references auth.users (id) on delete cascade,
  email text not null,
  level text not null check (level in ('partner', 'professional')),
  professional_id uuid references public.professionals (id) on delete cascade,
  invited_by uuid references auth.users (id) on delete set null,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'cancelled')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days',
  last_sent_at timestamptz not null default now(),
  sent_count integer not null default 1,
  check (level = 'professional' or professional_id is null)
);
create unique index team_invites_one_pending on public.team_invites (shop_id, invitee_user_id) where status = 'pending';
alter table public.team_invites enable row level security;
revoke all on table public.team_invites from anon, authenticated;

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'appointment_awaiting_confirmation', 'appointment_booked', 'appointment_confirmed', 'appointment_cancelled', 'appointment_rescheduled',
  'recurrence_requested', 'recurrence_accepted', 'recurrence_rejected', 'recurrence_cancel_requested', 'recurrence_cancel_accepted',
  'recurrence_cancel_declined', 'payout_due', 'payout_paid', 'package_activated', 'package_ended',
  'team_invite_accepted', 'team_invite_declined'));
alter table public.notification_outbox drop constraint notification_outbox_event_type_check;
alter table public.notification_outbox add constraint notification_outbox_event_type_check check (event_type in (
  'appointment.booked', 'appointment.cancelled', 'appointment.rescheduled', 'appointment.reminder', 'recurrence.conflict',
  'appointment.confirmed', 'staff.awaiting_confirmation', 'staff.booked', 'staff.cancelled', 'staff.rescheduled', 'recurrence.requested',
  'recurrence.accepted', 'recurrence.rejected', 'recurrence.cancel_requested', 'recurrence.cancel_accepted', 'recurrence.cancel_declined',
  'payout.due', 'payout.paid', 'appointment.reminder_email', 'package.activated', 'package.ended',
  'team.invite_email', 'team.invite_accepted', 'team.invite_declined'));

-- The caller's business as a partner; refuses anyone else.
create function public.require_partner_shop()
returns uuid language plpgsql stable security definer set search_path = pg_catalog, public, pg_temp as $$
declare shop uuid;
begin
  select m.shop_id into shop from public.shop_members m where m.user_id = auth.uid() and m.role = 'partner';
  if shop is null then
    raise exception using errcode = '42501', message = 'FORBIDDEN';
  end if;
  return shop;
end;
$$;

-- One business per account: used when inviting and again when accepting.
create function public.is_in_other_business(p_user uuid, p_shop uuid)
returns boolean language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
  select exists (select 1 from public.shop_members where user_id = p_user and shop_id <> p_shop)
      or exists (select 1 from public.professionals where user_id = p_user and shop_id <> p_shop and active and archived_at is null);
$$;

create function public.queue_team_invite_email(p_invite uuid)
returns void language sql security definer set search_path = pg_catalog, public, pg_temp as $$
  insert into public.notification_outbox (event_key, event_type, recipient_user_id, payload)
  select format('team-invite:%s:%s', i.id, i.sent_count), 'team.invite_email', i.invitee_user_id,
    jsonb_build_object('shop_id', s.id, 'shop_name', s.name, 'level', i.level)
  from public.team_invites i join public.shops s on s.id = i.shop_id
  where i.id = p_invite
  on conflict (event_key) do nothing;
$$;
revoke all on function public.require_partner_shop(), public.is_in_other_business(uuid, uuid), public.queue_team_invite_email(uuid)
  from public, anon, authenticated;

-- 'invited': an invite was recorded and e-mailed. 'new_account': no account (or only the never-used one this business already created),
-- so the caller runs the usual account invite.
create function public.create_team_invite(p_email text, p_level text, p_professional_id uuid default null)
returns text language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  shop uuid := public.require_partner_shop();
  clean text := lower(btrim(p_email));
  account record;
  invite uuid;
begin
  if p_level not in ('partner', 'professional') or coalesce(clean, '') = '' or (p_level = 'professional') <> (p_professional_id is not null) then
    raise exception using errcode = 'P0062', message = 'TEAM_INVITE_INVALID';
  end if;
  -- Serialises the invites of a business, so the limits below hold.
  perform 1 from public.shops where id = shop for update;

  select id, email_confirmed_at, last_sign_in_at into account from auth.users where lower(email) = clean;
  if account.id is null then
    return 'new_account';
  end if;
  if public.is_in_other_business(account.id, shop) then
    raise exception using errcode = 'P0060', message = 'TEAM_OTHER_BUSINESS';
  end if;
  -- Resending the account invite of someone who never used it: the usual flow does that.
  if account.last_sign_in_at is null and account.email_confirmed_at is null and (
    exists (select 1 from public.shop_members where shop_id = shop and user_id = account.id)
    or exists (select 1 from public.professionals where shop_id = shop and user_id = account.id and id = p_professional_id)
  ) then
    return 'new_account';
  end if;
  if exists (select 1 from public.shop_members where shop_id = shop and user_id = account.id)
    or exists (select 1 from public.professionals where shop_id = shop and user_id = account.id and active and archived_at is null)
  then
    raise exception using errcode = 'P0061', message = 'TEAM_ALREADY_MEMBER';
  end if;
  if p_level = 'professional' and not exists (
    select 1 from public.professionals where id = p_professional_id and shop_id = shop and user_id is null and active and archived_at is null
  ) then
    raise exception using errcode = 'P0062', message = 'TEAM_INVITE_INVALID';
  end if;
  if exists (select 1 from public.team_invites where shop_id = shop and invitee_user_id = account.id and last_sent_at > now() - interval '10 minutes')
    or (select count(*) from public.team_invites where shop_id = shop and created_at > now() - interval '1 day') >= 20
  then
    raise exception using errcode = 'P0063', message = 'TEAM_INVITE_RATE_LIMITED';
  end if;

  update public.team_invites set status = 'cancelled' where shop_id = shop and invitee_user_id = account.id and status = 'pending';
  insert into public.team_invites (shop_id, invitee_user_id, email, level, professional_id, invited_by)
  values (shop, account.id, clean, p_level, p_professional_id, auth.uid())
  returning id into invite;
  insert into public.shop_member_events (shop_id, actor_user_id, target_user_id, action, role)
  values (shop, auth.uid(), account.id, 'invited', case when p_level = 'partner' then 'partner'::public.shop_member_role end);
  perform public.queue_team_invite_email(invite);

  return 'invited';
end;
$$;

create function public.resend_team_invite(p_invite_id uuid)
returns void language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  shop uuid := public.require_partner_shop();
  invite public.team_invites%rowtype;
begin
  select * into invite from public.team_invites where id = p_invite_id and shop_id = shop and status = 'pending' for update;
  if not found then
    raise exception using errcode = 'P0062', message = 'TEAM_INVITE_INVALID';
  end if;
  if invite.last_sent_at > now() - interval '10 minutes' then
    raise exception using errcode = 'P0063', message = 'TEAM_INVITE_RATE_LIMITED';
  end if;
  update public.team_invites set last_sent_at = now(), sent_count = sent_count + 1, expires_at = now() + interval '7 days' where id = invite.id;
  perform public.queue_team_invite_email(invite.id);
end;
$$;

create function public.cancel_team_invite(p_invite_id uuid)
returns void language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  shop uuid := public.require_partner_shop();
  invitee uuid;
begin
  update public.team_invites set status = 'cancelled' where id = p_invite_id and shop_id = shop and status = 'pending'
  returning invitee_user_id into invitee;
  if invitee is null then
    raise exception using errcode = 'P0062', message = 'TEAM_INVITE_INVALID';
  end if;
  delete from public.notification_outbox where event_key like format('team-invite:%s:%%', p_invite_id) and status in ('pending', 'failed');
  insert into public.shop_member_events (shop_id, actor_user_id, target_user_id, action) values (shop, auth.uid(), invitee, 'cancelled');
end;
$$;

-- Pending invites of both kinds: 'invite' (an existing account, id = invite) and 'account' (a new e-mail never used, id = that account).
create function public.list_team_invites()
returns table (kind text, id uuid, email text, level text, professional_id uuid, created_at timestamptz, expired boolean)
language plpgsql stable security definer set search_path = pg_catalog, public, pg_temp as $$
#variable_conflict use_column
declare shop uuid := public.require_partner_shop();
begin
  return query
  select 'invite', i.id, i.email, i.level, i.professional_id, i.created_at, i.expires_at < now()
  from public.team_invites i where i.shop_id = shop and i.status = 'pending'
  union all
  select 'account', u.id, u.email::text, 'partner', null::uuid, m.created_at, false
  from public.shop_members m join auth.users u on u.id = m.user_id
  where m.shop_id = shop and u.last_sign_in_at is null
  union all
  select 'account', u.id, u.email::text, 'professional', p.id, coalesce(p.invited_at, p.created_at), false
  from public.professionals p join auth.users u on u.id = p.user_id
  where p.shop_id = shop and p.active and u.last_sign_in_at is null
    and not exists (select 1 from public.shop_members m where m.user_id = p.user_id)
  order by 6, 3;
end;
$$;

-- The caller's own pending invites, with what they hold as a customer (the screen warns before they accept).
create function public.get_my_team_invites()
returns table (id uuid, shop_name text, shop_slug text, level text, expires_at timestamptz, upcoming_bookings integer, active_plans integer, packages_with_sessions integer)
language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
  with mine as (select c.id from public.customers c where c.user_id = auth.uid())
  select i.id, s.name, s.slug, i.level, i.expires_at,
    (select count(*)::int from public.appointments a where a.customer_id in (select id from mine) and a.status in ('scheduled', 'confirmed') and a.starts_at > now()),
    (select count(*)::int from public.recurrence_series r where r.customer_id in (select id from mine) and r.active),
    (select count(*)::int from public.customer_packages cp where cp.customer_id in (select id from mine) and cp.status::text = 'active'
      and (select coalesce(sum(it.quantity), 0) from public.customer_package_items it where it.customer_package_id = cp.id)
        > (select count(*) from public.appointments a join public.customer_package_items it on it.id = a.customer_package_item_id
           where it.customer_package_id = cp.id and a.status in ('scheduled', 'confirmed', 'completed')))
  from public.team_invites i join public.shops s on s.id = i.shop_id
  where i.invitee_user_id = auth.uid() and i.status = 'pending' and i.expires_at > now()
  order by i.created_at;
$$;

-- Tells every partner but the one acting how an invite ended.
create function public.tell_partners_about_invite(p_invite public.team_invites, p_outcome text)
returns void language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  partner uuid;
  params jsonb;
begin
  select jsonb_build_object('name', coalesce(nullif(btrim(full_name), ''), p_invite.email), 'level', p_invite.level)
  into params from public.profiles where user_id = p_invite.invitee_user_id;
  for partner in select public.shop_partner_ids(p_invite.shop_id) loop
    perform public.add_inbox_event(partner, p_invite.shop_id, 'team_invite_' || p_outcome, params,
      format('teaminvite:%s:%s:%s', p_invite.id, p_outcome, partner), 'team.invite_' || p_outcome);
  end loop;
end;
$$;
revoke all on function public.tell_partners_about_invite(public.team_invites, text) from public, anon, authenticated;

create function public.accept_team_invite(p_invite_id uuid)
returns void language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  actor uuid := auth.uid();
  invite public.team_invites%rowtype;
begin
  select * into invite from public.team_invites
  where id = p_invite_id and invitee_user_id = actor and status = 'pending' and expires_at > now() for update;
  if not found or not exists (select 1 from auth.users where id = actor and email_confirmed_at is not null) then
    raise exception using errcode = 'P0062', message = 'TEAM_INVITE_INVALID';
  end if;
  if public.is_in_other_business(actor, invite.shop_id) then
    raise exception using errcode = 'P0060', message = 'TEAM_OTHER_BUSINESS';
  end if;
  if exists (select 1 from public.shop_members where user_id = actor)
    or exists (select 1 from public.professionals where user_id = actor and active and archived_at is null)
  then
    raise exception using errcode = 'P0061', message = 'TEAM_ALREADY_MEMBER';
  end if;

  -- A deactivated link left from before would block the new one (one professional per account).
  update public.professionals set user_id = null, updated_at = now() where user_id = actor;

  if invite.level = 'partner' then
    insert into public.shop_members (shop_id, user_id, invited_by) values (invite.shop_id, actor, invite.invited_by);
    update public.profiles set role = 'owner' where user_id = actor;
  else
    update public.professionals set user_id = actor, invited_at = now(), updated_at = now()
    where id = invite.professional_id and shop_id = invite.shop_id and user_id is null and active and archived_at is null;
    if not found then
      raise exception using errcode = 'P0062', message = 'TEAM_INVITE_INVALID';
    end if;
    update public.profiles set role = 'professional' where user_id = actor;
  end if;

  update public.team_invites set status = 'accepted' where id = invite.id;
  insert into public.shop_member_events (shop_id, actor_user_id, target_user_id, action, role)
  values (invite.shop_id, actor, actor, 'accepted', case when invite.level = 'partner' then 'partner'::public.shop_member_role end);
  perform public.tell_partners_about_invite(invite, 'accepted');
end;
$$;

create function public.decline_team_invite(p_invite_id uuid)
returns void language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare invite public.team_invites%rowtype;
begin
  update public.team_invites set status = 'declined' where id = p_invite_id and invitee_user_id = auth.uid() and status = 'pending'
  returning * into invite;
  if invite.id is null then
    raise exception using errcode = 'P0062', message = 'TEAM_INVITE_INVALID';
  end if;
  insert into public.shop_member_events (shop_id, actor_user_id, target_user_id, action) values (invite.shop_id, auth.uid(), auth.uid(), 'declined');
  perform public.tell_partners_about_invite(invite, 'declined');
end;
$$;

revoke all on function public.create_team_invite(text, text, uuid), public.resend_team_invite(uuid), public.cancel_team_invite(uuid),
  public.list_team_invites(), public.get_my_team_invites(), public.accept_team_invite(uuid), public.decline_team_invite(uuid) from public, anon;
grant execute on function public.create_team_invite(text, text, uuid), public.resend_team_invite(uuid), public.cancel_team_invite(uuid),
  public.list_team_invites(), public.get_my_team_invites(), public.accept_team_invite(uuid), public.decline_team_invite(uuid) to authenticated;

-- The invite e-mail needs the address and goes to no device. Otherwise this is the 0082 definition.
create or replace function public.claim_notification_batch(target_limit integer default 50)
returns table (id uuid, event_type text, payload jsonb, expo_push_token text, attempts integer, max_attempts integer, locale text, web_subscription jsonb, web_origin text, shop_slug text, shop_name text, recipient_role text, recipient_email text)
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
begin
  return query
  with candidates as (
    select outbox.id
    from public.notification_outbox outbox
    where outbox.status in ('pending', 'failed')
      and outbox.available_at <= clock_timestamp()
      and outbox.attempts < outbox.max_attempts
    order by outbox.created_at
    for update skip locked
    limit greatest(1, least(coalesce(target_limit, 50), 100))
  ), claimed as (
    update public.notification_outbox outbox
    set status = 'sending',
        attempts = outbox.attempts + 1,
        claimed_at = clock_timestamp(),
        updated_at = clock_timestamp()
    from candidates
    where outbox.id = candidates.id
    returning outbox.*
  )
  select claimed.id,
         claimed.event_type,
         claimed.payload,
         tokens.expo_push_token,
         claimed.attempts,
         claimed.max_attempts,
         coalesce(tokens.locale, 'en'),
         tokens.web_subscription,
         tokens.web_origin,
         shops.slug,
         shops.name,
         profiles.role::text,
         accounts.email::text
  from claimed
  left join public.notification_tokens tokens
    on tokens.user_id = claimed.recipient_user_id
   and tokens.active
   and claimed.event_type not in ('appointment.reminder_email', 'team.invite_email')
  left join public.shops shops
    on shops.id = case
      when claimed.payload ->> 'shop_id' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        then (claimed.payload ->> 'shop_id')::uuid
    end
  left join public.profiles profiles
    on profiles.user_id = claimed.recipient_user_id
  left join auth.users accounts
    on accounts.id = claimed.recipient_user_id
   and claimed.event_type in ('appointment.reminder_email', 'team.invite_email');
end;
$$;
