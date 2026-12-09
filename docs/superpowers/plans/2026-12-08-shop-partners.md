# Shop Partners and Invites Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task, inline. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Several equal owners per business, and invites that work for people who already have a Zenc account.

**Architecture:** `shop_members` becomes the source of owner access behind the unchanged `is_shop_owner`; `shops.owner_user_id` stays as the primary-partner pointer. Invites for existing accounts are app records (`team_invites`) accepted by the invitee; new e-mails keep the GoTrue invite.

**Tech Stack:** Supabase Postgres + pgTAP, Edge Functions (Jest), Expo Router, react-query, i18next, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-06-shop-partners-design.md`

## Global Constraints

- Do not start before Blocks B, C and E are merged; rebase on main first.
- The spec's open questions must be answered first. This plan follows the recommended answers.
- Migrations are append-only; use the next free numbers (`NNNN` below) and next free pgTAP numbers (`NNN`). New error codes start at `P0060` (check `src/lib/errors/domain-errors.ts`).
- Never `db reset`; apply with `npx supabase migration up`.
- Existing pgTAP, Jest and Playwright specs pass unchanged (zero impact). An old assertion that has to change is reported.
- Copy in pt, en and es. Say "estabelecimento/negócio". Pop-ups are centred cards with an X.
- No test constant has "password" in its name.
- After each task: `npx tsc --noEmit`, `npx eslint .`, commit.

---

## Re-checked against main 97dcc50 (2026-12-08, B, C and E merged)

- Numbers for PR 1: migrations `0101_shop_members`, `0102_partner_notifications`, `0103_account_deletion_both_sides`; pgTAP `083`, `084`.
- Block C added **no** new "my shop" lookup (it redefined existing ones): there are 12, all `security definer`, and the mechanical rewrite covers them. The spec's "Block C adds 4" is wrong.
- Owner-addressed notifications are still the same five functions. Block E's trigger and Block B's category policies use `is_shop_owner`, so partners inherit them with no change.
- `scripts/rehearse-members.sql` becomes `scripts/rehearse-members.sh <decrypted backup folder>`: the backup is three SQL files plus `counts.csv` (`docs/restore-runbook.md`), so restoring and comparing is one command the user runs. It prints counts and totals only.

---

# PR 1: access (nothing visible changes)

### Task 1: `shop_members` and the same answers from `is_shop_owner`

**Files:** Create `supabase/migrations/NNNN_shop_members.sql`, `supabase/tests/NNN_shop_members.sql`.

**Produces:** `has_shop_role(uuid, shop_member_role[]) boolean`, `my_primary_user_id() uuid`, `shop_partner_ids(uuid) setof uuid`, tables `shop_members`, `shop_member_events`.

- [ ] **Step 1: Failing test.** Fixtures: two shops (inserted directly, as the seed does), an owner each, a professional, a customer. Assert: one `partner` row per shop equal to `owner_user_id`; `is_shop_owner` true only for that shop's owner and false for professional, customer, other owner and anonymous; a second partner inserted as `postgres` gets true, can `update public.shops set name` (RLS) and gets the same `get_shop_report` totals as the first; `select count(*) from pg_proc where pronamespace = 'public'::regnamespace and prosrc ~ 'owner_user_id\s*=\s*(auth\.uid|actor)'` is 0; a client cannot select or write `shop_members`.
- [ ] **Step 2: Run** `npx supabase test db $PWD/supabase/tests/NNN_shop_members.sql`; expect failure (`relation "public.shop_members" does not exist`).
- [ ] **Step 3: Migration**

```sql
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
```

Also in this migration, `create or replace` from their latest definitions: `notifications_set_shop` (staff shop from `shop_members` where `user_id = new.user_id`) and `create_shop` (also refuse `exists (select 1 from public.shop_members where user_id = p_owner_user_id)` with its current error).
- [ ] **Step 4:** `npx supabase migration up`, run the new test and the whole suite; compare the failure list with main's, number by number.
- [ ] **Step 5:** Commit `feat(db): shop members behind the owner check`.

### Task 2: owner notifications reach every partner

**Files:** Create `supabase/migrations/NNNN_partner_notifications.sql`; extend `supabase/tests/NNN_shop_members.sql`.

- [ ] **Step 1: Failing test:** with two partners, a customer booking, a recurrence request, a cancellation request, a recurrence conflict and `enqueue_payout_due_notifications` each give one inbox/outbox row per partner; with one partner the `event_key`s are exactly today's.
- [ ] **Step 2: Migration**, `create or replace` from the latest definitions of `appointments_inbox_events`, `request_recurrence`, `request_series_cancellation`, `enqueue_payout_due_notifications`, `enqueue_recurrence_conflict_notification`. Each replaces its single `owner_user` with a loop:

```sql
for owner_user in select public.shop_partner_ids(new.shop_id) loop
  if owner_user is distinct from professional_user then
    perform public.add_inbox_notification(owner_user, staff_kind, new, suffix, push_event);
  end if;
end loop;
```

Their keys already contain the recipient, except the conflict one: keep `recurrence-conflict:<id>` for `owner_user_id` and use `recurrence-conflict:<id>:<user>` for the others.
- [ ] **Step 3:** run tests; commit `feat(db): owner notifications go to every partner`.

### Task 3: account deletion

**Files:** Create `supabase/migrations/NNNN_account_deletion_both_sides.sql`, `supabase/tests/NNN_account_deletion_both_sides.sql`.

- [ ] **Step 1: Failing test:** a `professional` account that also has a customer row with a future booking gets `P0018`; without it, both the customer data is anonymised and the professional row released; a seller of a package can be deleted from `auth.users`.
- [ ] **Step 2: Migration:** `prepare_account_deletion` still refuses `owner`; it runs the customer block of 0054 when a customer row exists and the professional block when a professional row exists (both, not one by role). Then:

```sql
alter table public.customer_packages
  drop constraint customer_packages_sold_by_user_id_fkey,
  add constraint customer_packages_sold_by_user_id_fkey foreign key (sold_by_user_id) references auth.users (id) on delete set null,
  drop constraint customer_packages_ended_by_fkey,
  add constraint customer_packages_ended_by_fkey foreign key (ended_by) references auth.users (id) on delete set null;
```
- [ ] **Step 3:** run tests; commit `fix(db): account deletion covers both sides`.

### Task 4: PR 1 gate and rehearsal

- [ ] Full gate: tsc, eslint, jest, pgTAP (compare with main), clean-database run, Playwright. No spec file may need a change.
- [ ] Write `scripts/rehearse-members.sql`: before/after counts of shops, members, and `get_shop_report` totals per owner. The user runs it on the restored production backup.
- [ ] Report; open the PR only when told.

---

# PR 2: team

### Task 5: invites for existing accounts (database)

**Files:** Create `supabase/migrations/NNNN_team_invites.sql`, `supabase/tests/NNN_team_invites.sql`.

**Produces (all security definer, `authenticated`):**

| Function | Who | Returns / does |
|---|---|---|
| `create_team_invite(p_email text, p_level text, p_professional_id uuid default null)` | partner | `'invited'` or `'new_account'` |
| `resend_team_invite(p_invite_id uuid)` / `cancel_team_invite(p_invite_id uuid)` | partner | void |
| `list_team_invites()` | partner | `kind, id, email, level, created_at, expires_at, expired`; `kind = 'account'` rows are new-e-mail invites never signed in (a linked professional or partner without `last_sign_in_at`), `id` = that user id |
| `get_my_team_invites()` | invitee | `id, shop_name, shop_slug, level, expires_at, upcoming_bookings, active_plans, packages_with_sessions` |
| `accept_team_invite(p_invite_id uuid)` / `decline_team_invite(p_invite_id uuid)` | invitee | void |

Errors: `P0060 TEAM_OTHER_BUSINESS`, `P0061 TEAM_ALREADY_MEMBER`, `P0062 TEAM_INVITE_INVALID` (not pending, expired, not yours), `P0063 TEAM_INVITE_RATE_LIMITED`.

- [ ] **Step 1: Failing test:** each row of the table and each error; non-partner and anonymous refused; refusal for owner, partner and active professional elsewhere; a deactivated link elsewhere is allowed and released on accept; accept sets membership or `professionals.user_id` and the role; accept/decline notify every partner; resend within 10 minutes and the 21st invite of a day are refused; an expired invite cannot be accepted; the invite e-mail row exists in the outbox with `event_type = 'team.invite_email'`.
- [ ] **Step 2: Migration.** Table:

```sql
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
  check ((level = 'professional') = (professional_id is not null))
);
create unique index team_invites_one_pending on public.team_invites (shop_id, invitee_user_id) where status = 'pending';
alter table public.team_invites enable row level security;
revoke all on table public.team_invites from anon, authenticated;
```

"Part of another business" is one function used by create and accept:

```sql
create function public.is_in_other_business(p_user uuid, p_shop uuid)
returns boolean language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
  select exists (select 1 from public.shop_members where user_id = p_user and shop_id <> p_shop)
      or exists (select 1 from public.professionals where user_id = p_user and shop_id <> p_shop and active and archived_at is null);
$$;
```

Extend the outbox `event_type` check (copy the latest list) with `team.invite_email`, `team.invite_accepted`, `team.invite_declined`; `claim_notification_batch` returns `recipient_email` for `team.invite_email` too and joins no device tokens for it.
- [ ] **Step 3:** run tests; commit `feat(db): invites for existing accounts`.

### Task 6: partner management (database)

**Files:** Create `supabase/migrations/NNNN_partner_management.sql`, `supabase/tests/NNN_partner_management.sql`.

**Produces:** `list_shop_partners()` (`user_id, full_name, email, signed_in, is_me`), `promote_professional_to_partner(uuid)`, `demote_partner(uuid)`, `remove_partner(uuid)`, `leave_business()`, `remove_staff_access(uuid)`. Error `P0064 TEAM_LAST_PARTNER`.

- [ ] **Step 1: Failing test:** happy path and log row of each; non-partner refused; the guard on demote, remove and leave counts only partners with `last_sign_in_at`; leaving as primary moves `owner_user_id` to the oldest signed-in partner and `materialize_recurrence_job` still runs; removed accounts have role `customer` and no professional link, the professional row and its appointments stay; `demote_partner` creates the professional row when missing.
- [ ] **Step 2: Migration.** One private helper does every removal of membership, so the guard exists once:

```sql
create function public.drop_partner(p_shop uuid, p_user uuid)
returns void language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare next_primary uuid;
begin
  -- Locks the shop so two partners cannot remove each other at the same time.
  perform 1 from public.shops where id = p_shop for update;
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
revoke all on function public.drop_partner(uuid, uuid) from public, anon, authenticated;
```
- [ ] **Step 3:** run tests; commit `feat(db): partner management`.

### Task 7: Edge Functions

**Files:** Modify `supabase/functions/invite-professional/handler.ts`, `supabase/functions/dispatch-notifications/{dispatch,email,index,messages}.ts`, `supabase/templates/invite.html`; tests next to the existing function tests in `tests/unit`.

- [ ] Failing Jest tests with injected fetch: the handler calls `create_team_invite` with the caller's token first; `invited` → 200 `{ invited: true, email }` and no GoTrue call; `new_account` → today's flow; `{ level: 'partner', email }` without `professionalId` → GoTrue invite, `shop_members` insert, role `owner`; resend of an unused partner account; RPC error codes pass through.
- [ ] Handler: accept `level`; grant `service_role` insert on `shop_members` in the migration of Task 6.
- [ ] Handler `action: 'cancel'` with a user id: partner only, the account belongs to this business and never signed in or confirmed → delete it (same guard as resend). Test the refusal for a used account.
- [ ] Dispatcher: `buildInviteEmail({ shop_name, level }, url)` with subject "Você foi convidado para ser sócio de {negócio} no Zenc" (or "funcionário"), URL `buildShopUrl(template, slug, "/invite")`; push/inbox texts for accepted and declined.
- [ ] Reminder e-mail: when `recipient_role` is not `customer`, no "Ver meus agendamentos" button; add "Para cancelar ou remarcar, fale com o estabelecimento."
- [ ] Commit `feat(functions): partner and existing-account invites`.

### Task 8: the invitee's side

**Files:** Create `app/invite.tsx`, `src/features/team/api.ts`, `src/features/team/InviteCard.tsx`; modify `app/(customer)/(tabs)/home.tsx`, `src/features/auth/session.ts`, `src/features/shops/shop-route.ts`, locales, `src/lib/errors/domain-errors.ts`.

- [ ] Failing Jest: card on home only with a pending invite; `/invite` shows business, level and the warnings with the three counts; Aceitar refetches the profile and goes to the staff home; Recusar removes the card; expired and other-account cases show a message; signed out, `/invite` goes to login and comes back; allowed on a "Em breve" business.
- [ ] Implement; commit `feat(app): accept or decline a team invite`.

### Task 9: Equipe

**Files:** Modify `app/(owner)/professionals.tsx`, `app/(owner)/professional-profile.tsx`, `app/(owner)/manage.tsx` (label "Equipe"), staff settings (e-mail reminder switch when the account has a customer record); create `src/features/team/PartnersSection.tsx`, `src/features/team/PendingInvites.tsx`.

- [ ] Failing Jest: partner list with "você"; invite pop-up; pending list with Reenviar and Cancelar (both kinds of invite); each action asks for confirmation; the last-partner message; "Tornar sócio" and "Remover acesso" on the professional page; the "already part of another business" message.
- [ ] Implement; screenshot every new screen and pop-up (pt, 390px); commit `feat(owner): partners and pending invites in Equipe`.

### Task 10: browser tests and gate

- [ ] `tests/e2e/shop-partners.web.spec.ts`: a partner invites an existing account; that account accepts from the home card and sees the revenue; demote, then remove; a customer sees the warning and declines.
- [ ] Full gate as in Task 4, plus `PLAYWRIGHT_ENGINES=all` once. Report; open the PR only when told.
