# Shop partners and invites for existing accounts

Date: 2026-12-06, revised 2026-12-08 against main 4f7a51d. Status: revised design, waiting for the answers in "Open questions"; not implemented.

## Problem

1. A business has exactly one owner (`shops.owner_user_id`). Equal partners need several accounts with the owner's full access.
2. Inviting an e-mail that already has a Zenc account fails today (`PROFESSIONAL_INVITE_CONFLICT`), so a customer can never become staff or partner.

A manager level is expected later. It must arrive without remodelling access again.

## Current model (checked against the code)

- **Owner access:** `is_shop_owner(shop_id)` compares `shops.owner_user_id` with `auth.uid()` and is used across the migrations (about 100 calls).
- **Direct uses of `owner_user_id`** in the live functions:
  - find "my shop" from the caller: `get_my_shop`, the report, payout and rent functions, `find_customers_by_name` (11 today; Block C adds 4);
  - address owner notifications: `appointments_inbox_events`, `enqueue_payout_due_notifications`, `enqueue_recurrence_conflict_notification`, `request_recurrence`, `request_series_cancellation`;
  - **impersonate the owner** to run the owner-gated recurrence engine: `materialize_recurrence_job`, `materialize_shop_as_owner`;
  - others: `is_shop_owner`, `set_shop_hours`, `notifications_set_shop`, `create_shop`;
  - the policy `shops_update_owner` ends in `with check (auth.uid() = owner_user_id)`.
- `shops.owner_user_id` is `not null unique references profiles on delete restrict`, and clients cannot update it.
- **Staff access:** `professionals.user_id` (unique when set). A trigger lets a client link only their own account.
- **Routing:** one `profiles.role` per account (`owner` / `professional` / `customer`). On the web, staff are sent to their own business's subdomain, and a session belongs to one subdomain.
- **Invite today:** `invite-professional` (Edge Function) creates the account with GoTrue's invite e-mail; resend deletes a never-used account and invites again.
- **Removal:** staff can only be deactivated. The account keeps the role `professional` and then sees an error screen.

## Decisions (user)

| Topic | Decision |
|---|---|
| Model | `shop_members(shop_id, user_id, role)`; only `partner` exists now, `manager` later as an enum value. Staff stay on `professionals.user_id`. |
| Levels offered | Sócio (the owner's full access) and Funcionário. |
| Equality | Any partner can invite, demote or remove another. A business always keeps at least one partner. Every change is logged. |
| Também atende | Each partner has the owner's "também atendo" toggle. |
| Notifications | What goes to "the owner" goes to every partner, each with their own preferences. |
| One business per account | Someone who is owner, partner or professional of another business is refused at invite time: "Esta pessoa já faz parte de outro negócio no Zenc". |
| Invite, existing account (partner or staff) | E-mail "Você foi convidado para ser sócio (ou funcionário) de {negócio} no Zenc" with a link to the normal login (no magic link). After signing in, an invite card on their home shows the business, the level and the warnings, with "Aceitar" and "Recusar". |
| Invite record | Valid 7 days. Equipe has "Convites pendentes" (e-mail, level, date) with "Reenviar" and "Cancelar". Partners are notified on accept or decline. |
| Invite, no account | Today's flow (create the account, set a password, fixed resend). |
| Customer who accepts | Becomes staff or partner. Their future customer bookings at any business stay valid, reminders keep coming by e-mail, the accept screen warns first ("Você tem N agendamentos como cliente…"), the customer area disappears, so no new customer bookings with that account. Accepted limitation; dual-role accounts are a later block. |
| Zero impact | Required, including the rehearsal on a restored production backup. |

## Design

### Access

- `shop_member_role` enum (`partner`); `shop_members(shop_id, user_id, role, invited_by, created_at)`, primary key `(shop_id, user_id)`, **unique `(user_id)`**, foreign keys to `shops` and `profiles` with `on delete cascade`. RLS on, no direct grants.
- `shop_member_events(id, shop_id, actor_user_id, target_user_id, action, role, created_at)`: the log.
- Backfill in the same migration: `(id, owner_user_id, 'partner')` for every shop.
- `has_shop_role(shop_id, roles)`; `is_shop_owner(shop_id)` becomes `has_shop_role(shop_id, '{partner}')`, same name and signature.
- Every `owner_user_id = auth.uid()` lookup becomes `owner_user_id = my_primary_user_id()` (the primary partner of the caller's shop). The migration rewrites them mechanically (`pg_get_functiondef` + one regex, then `execute`), so signatures, security, search_path and grants stay, and functions added by later blocks are included. A test asserts none is left.
- `shops_update_owner` becomes `using` and `with check (is_shop_owner(id))`. Without this a second partner cannot save the business screen.
- **`owner_user_id` becomes the "primary partner" pointer** (open question 1): always a current partner who has signed in; when that person leaves, is demoted or removed, it moves to the oldest remaining one. The impersonation jobs, the `unique` and `restrict` constraints and `create_shop` keep working. Who created the business stays in `shop_member_events`.
- `create_shop` also inserts the membership and refuses an account that has one.
- Owner notifications loop over `shop_partner_ids(shop_id)`. A shop with one partner produces exactly today's rows and keys.

### Invites for existing accounts

- `team_invites(id, shop_id, invitee_user_id, email, level, professional_id, invited_by, status, created_at, expires_at, last_sent_at, sent_count)`; one pending invite per shop and account; no direct grants. `expired` is `expires_at < now()`.
- `create_team_invite(email, level, professional_id)`: partner only. If the e-mail has an account, it checks the refusals, records the invite, queues the e-mail and returns `invited`; otherwise returns `new_account` and the Edge Function runs today's flow.
- The e-mail goes through the existing notification outbox and Resend (`team.invite_email`, Portuguese like the reminders). It links to `https://<slug>.zencpro.app/invite`.
- Limits (GoTrue's limit does not cover this e-mail): one resend per invite per 10 minutes, 20 invites per business per day.
- `/invite` screen, also reachable from a card on the customer home of any business. It is allowed on a business that is still "Em breve" (a partner invited during setup).
- `accept_team_invite(id)` checks again (pending, not expired, e-mail confirmed, still free), releases an inactive old professional link, applies the membership or the professional link, sets the role and notifies the partners. `decline_team_invite(id)` records and notifies.

### Partners and removal

- `promote_professional_to_partner`, `demote_partner` (creates the professional row if missing), `remove_partner`, `leave_business`, `remove_staff_access` (open question 2).
- Removing someone unlinks the account (`role = 'customer'`); the professional row, its agenda and history stay until someone deactivates it.
- **Last-partner guard** counts only partners who have signed in, so a never-opened invite cannot leave the business without anyone able to enter.

### Partner invite with no account

`invite-professional` gains `level: 'partner'` (no professional row): GoTrue invite, membership, role `owner`. Resend works as today. Invite e-mail text says "sócio".

### What a customer-turned-staff keeps

- Bookings, plans and packages stay. The warning on `/invite` counts upcoming bookings, active recurring plans (they keep creating appointments) and packages with sessions left, and says changes are made with each business.
- The reminder e-mail for a non-customer account drops the "Ver meus agendamentos" button (it would open the staff area) and says to contact the business.
- The staff settings show the "Lembretes por e-mail" switch when the account has a customer record (the e-mail tells people to turn it off there).
- **Account deletion** (`prepare_account_deletion`) handles both sides for any non-partner: today the professional branch leaves the customer data untouched and ignores future customer bookings.
- `customer_packages.sold_by_user_id` and `ended_by` get `on delete set null`: today a staff member who sold a package cannot delete the account (existing bug).
- Known limit: a business booking this person by e-mail for the first time will not link the account (those lookups match `customer` accounts only).

### App

Equipe is `app/(owner)/professionals.tsx` (menu label becomes "Equipe"):
- "Sócios": name, e-mail, "você"; "Convidar sócio"; "Tornar funcionário" / "Remover" on others; "Sair do negócio" on yourself;
- "Convites pendentes": e-mail, level, date, "Reenviar", "Cancelar";
- the professional page keeps its staff invite and adds "Tornar sócio" and "Remover acesso".

Every action uses the standard confirmation pop-up. A partner's app is the owner's app. Copy in pt, en and es.

## Zero-impact requirement

1. Backfill in the same transaction as the table.
2. `is_shop_owner` answers the same for every existing user (pgTAP: owner, staff, customer, anonymous).
3. Same function names, signatures and error codes.
4. With one partner: same notification recipients and keys; same `get_shop_report` totals.
5. Existing owner, staff and customer specs pass unchanged.
6. Dev deploy and the user's test; then the latest production backup restored into a scratch local database (decrypted by the user, never leaves their machine), migration applied, every owner still passes and report totals match.
7. Production approval at a quiet hour; fixes go forward in new migrations.

## Delivery

Start after Blocks B, C and E are merged (C adds more owner lookups). Two PRs (open question 6):
1. **Access** (nothing visible): `shop_members`, the rewrites, notification fan-out, the two deletion fixes. The production rehearsal happens here.
2. **Team**: invites, partner management, screens, e-mail.

## Out of scope

Manager level; moving staff into `shop_members`; per-area permissions; dual-role accounts.

## Open questions (recommendation first)

1. `owner_user_id` as a moving "primary partner" pointer (recommended: the jobs that impersonate the owner and the delete restriction keep working), or kept fixed as the creator (then both jobs and the foreign key must change, and a creator who leaves can never delete the account).
2. Add "Remover acesso" for staff now (recommended: without it a customer who became staff never gets the customer area back), or later.
3. Should invites to new e-mails also appear in "Convites pendentes" until first sign-in (recommended: yes, one list; Cancelar deletes the unused account)?
4. A customer with an active recurring plan accepts: allow with the warning (recommended), or require cancelling the plan first?
5. Someone whose professional link at another business is deactivated: free to be invited (recommended), or still "part of another business"?
6. Two PRs (recommended) or one.
