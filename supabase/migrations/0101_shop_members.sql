-- Several equal owners per business. shop_members is now what "is the owner" means; shops.owner_user_id stays as the primary partner
-- (one of the members), which the recurrence jobs and the unique/restrict constraints still use. Spec: 2026-12-06-shop-partners-design.md.

create type public.shop_member_role as enum ('partner');

create table public.shop_members (
  shop_id uuid not null references public.shops (id) on delete cascade,
  user_id uuid not null unique references public.profiles (user_id) on delete cascade,
  role public.shop_member_role not null default 'partner',
  invited_by uuid references public.profiles (user_id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (shop_id, user_id)
);

create table public.shop_member_events (
  id bigint generated always as identity primary key,
  shop_id uuid not null references public.shops (id) on delete cascade,
  actor_user_id uuid references public.profiles (user_id) on delete set null,
  target_user_id uuid references public.profiles (user_id) on delete set null,
  action text not null check (action in ('created', 'invited', 'accepted', 'declined', 'cancelled', 'promoted', 'demoted', 'removed', 'left')),
  role public.shop_member_role,
  created_at timestamptz not null default now()
);

alter table public.shop_members enable row level security;
alter table public.shop_member_events enable row level security;
revoke all on table public.shop_members, public.shop_member_events from anon, authenticated;

-- The primary partner (owner_user_id) is always a member. A trigger, so create_shop, the seed and every fixture need no change.
create function public.shops_add_primary_partner()
returns trigger language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
begin
  insert into public.shop_members (shop_id, user_id) values (new.id, new.owner_user_id)
  on conflict (shop_id, user_id) do nothing;
  return new;
end;
$$;
create trigger shops_add_primary_partner after insert or update of owner_user_id on public.shops
for each row execute function public.shops_add_primary_partner();

insert into public.shop_members (shop_id, user_id) select id, owner_user_id from public.shops;
insert into public.shop_member_events (shop_id, target_user_id, action, role)
select id, owner_user_id, 'created', 'partner' from public.shops;

create function public.has_shop_role(target_shop_id uuid, roles public.shop_member_role[])
returns boolean language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
  select exists (select 1 from public.shop_members m
                 where m.shop_id = target_shop_id and m.user_id = auth.uid() and m.role = any (roles));
$$;

create or replace function public.is_shop_owner(shop_id uuid)
returns boolean language sql stable security definer set search_path = pg_catalog, public, auth, pg_temp as $$
  select public.has_shop_role($1, array['partner']::public.shop_member_role[]);
$$;

-- The primary partner of the caller's own shop: what "owner_user_id = auth.uid()" compares against from now on.
create function public.my_primary_user_id()
returns uuid language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
  select s.owner_user_id from public.shop_members m join public.shops s on s.id = m.shop_id
  where m.user_id = auth.uid() and m.role = 'partner';
$$;

create function public.shop_partner_ids(target_shop_id uuid)
returns setof uuid language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
  select user_id from public.shop_members where shop_id = target_shop_id and role = 'partner' order by created_at, user_id;
$$;

revoke all on function public.shops_add_primary_partner(), public.has_shop_role(uuid, public.shop_member_role[]),
  public.my_primary_user_id(), public.shop_partner_ids(uuid) from public, anon, authenticated;

-- Every "my shop" lookup, including the ones added by later blocks. create or replace keeps grants. Only the right-hand side
-- changes: rewriting the column to "id" would be ambiguous in functions that return a column called id.
do $$
declare f record;
begin
  for f in select p.oid from pg_proc p
           where p.pronamespace = 'public'::regnamespace and p.prosrc ~ 'owner_user_id = (auth\.uid\(\)|actor)' loop
    execute regexp_replace(pg_get_functiondef(f.oid), 'owner_user_id = (auth\.uid\(\)|actor\y)',
                           'owner_user_id = public.my_primary_user_id()', 'g');
  end loop;
end;
$$;

drop policy "shops_update_owner" on public.shops;
create policy "shops_update_owner" on public.shops for update to authenticated
using (public.is_shop_owner(id)) with check (public.is_shop_owner(id));

-- A partner's notices belong to their business too.
CREATE OR REPLACE FUNCTION public.notifications_set_shop()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
begin
  if new.shop_id is null and new.appointment_id is not null then
    select shop_id into new.shop_id from public.appointments where id = new.appointment_id;
  end if;
  if new.shop_id is null then
    select m.shop_id into new.shop_id from public.shop_members m where m.user_id = new.user_id;
  end if;
  if new.shop_id is null then
    select p.shop_id into new.shop_id from public.professionals p where p.user_id = new.user_id and p.active limit 1;
  end if;
  return new;
end;
$function$;

-- One business per account: a partner cannot open a second one.
CREATE OR REPLACE FUNCTION public.create_shop(p_name text, p_slug text, p_owner_user_id uuid, p_timezone text DEFAULT 'America/Sao_Paulo'::text)
 RETURNS shops
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  owner_role public.profile_role;
  created public.shops;
  violated text;
begin
  select role into owner_role from public.profiles where user_id = p_owner_user_id;
  if not found
    or owner_role = 'professional'
    or exists (select 1 from public.professionals where user_id = p_owner_user_id)
    or exists (select 1 from public.shops where owner_user_id = p_owner_user_id)
    or exists (select 1 from public.shop_members where user_id = p_owner_user_id)
  then
    raise exception using errcode = 'P0042', message = 'SHOP_OWNER_INVALID';
  end if;

  begin
    insert into public.shops (name, slug, owner_user_id, timezone, setup_completed_at)
    values (btrim(p_name), p_slug, p_owner_user_id, coalesce(p_timezone, 'America/Sao_Paulo'), null)
    returning * into created;
  exception when unique_violation or check_violation then
    get stacked diagnostics violated = constraint_name;
    if violated in ('shops_slug_key', 'shops_slug_format', 'shops_slug_not_reserved') then
      raise exception using errcode = 'P0041', message = 'SHOP_SLUG_INVALID';
    elsif violated = 'shops_owner_user_id_key' then
      raise exception using errcode = 'P0042', message = 'SHOP_OWNER_INVALID';
    end if;
    raise;
  end;

  update public.profiles set role = 'owner' where user_id = p_owner_user_id;

  return created;
end;
$function$;
