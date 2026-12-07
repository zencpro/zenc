# Shop partners: more than one owner per business

Date: 2026-12-06. Status: approved design, not planned yet.

## Problem

A business has exactly one owner: `shops.owner_user_id`. Businesses owned by equal partners need several accounts with the owner's full access. The first partner should be able to invite the others and choose their access level.

A manager level is expected later. This design must let it arrive without remodelling access again.

## Current model (facts the design rests on)

- **Owner access:**
  - `public.is_shop_owner(shop_id)` compares `shops.owner_user_id` with `auth.uid()`;
  - the migrations call it 106 times;
  - 16 more places compare `owner_user_id = auth.uid()` directly (reports, payouts, rent, commission history, shop resolution);
  - owner notifications are addressed through `owner_user_id` (0021, 0022, 0046, 0050, 0058, 0062, 0069, 0077).
- **Staff access:** through `professionals.user_id`.
  - `professionals` is also the bookable person (name, services, hours), and `user_id` is nullable: a professional may have no account.
  - The owner can "serve as a professional" with a linked `professionals` row.
- **App routing:** by `profiles.role` (`owner` / `professional` / `customer`), one per account.
  - An account belongs to at most one business.
  - `create_shop` refuses an owner who is already staff anywhere.

## Decisions

| Topic | Decision |
|---|---|
| Model | `public.shop_members(shop_id, user_id, role, invited_by, created_at)` with `role` an enum `shop_member_role`. Only `'partner'` exists now; `'manager'` is added later as an enum value. This is the long-term model (approach C), delivered at the smallest scope (partners only). |
| Staff | Unchanged in this delivery: staff access stays on `professionals.user_id`. Moving staff into `shop_members` is an optional later step. |
| Bookable person ≠ member | `professionals` stays the bookable resource. A partner who also serves customers has a linked `professionals` row, like the owner today. |
| Levels offered now | Sócio (partner, the owner's full access) and Funcionário (today's professional invite). |
| Equality | Any partner can invite, demote or remove another partner. A business always has at least one partner. Every change is logged. |
| Also serves customers | Each partner has the same "também atendo" toggle the owner has today. |
| Notifications | What goes to "the owner" today goes to every partner. Each partner's own e-mail and push preferences apply. |
| Accounts | One account = one business, as today. Someone already owning, partnering or working at another business cannot be invited as a partner. |
| `owner_user_id` | Kept, with the same values, as "who created the business" (history). It grants nothing beyond being the first partner. |

## Zero-impact requirement (production already has users)

Every existing user must notice nothing on the day this ships. These are requirements, each with a test or a check.

1. **Backfill in the same migration.** Every `shops` row inserts `(id, owner_user_id, 'partner')` into `shop_members` in the transaction that creates the table. There is no moment where an owner lacks access.
2. **Equivalence.** For every existing shop, and for any user, `has_shop_role(shop, '{partner}')` returns exactly what `is_shop_owner(shop)` returned before. pgTAP asserts this on fixtures with owners, staff, customers and anonymous users.
3. **Same function names and signatures.**
   - `is_shop_owner(shop_id)` keeps its name and signature and becomes `has_shop_role(shop_id, '{partner}')`, so the 106 call sites keep working untouched.
   - The 16 direct comparisons are rewritten to use it. Each rewritten function keeps its signature, its security (`security definer`, search_path) and its error codes.
4. **Staff, customers and routing untouched.** `professionals`, `is_shop_professional`, `profiles.role` and the app's role routing do not change. A partner's profile role is `owner`.
5. **Notifications identical with one partner.** A shop with a single partner notifies exactly the same account as today.
6. **Rehearsal on real data before production:**
   - The migration first reaches dev through the normal deploy, and the user tests there.
   - Before approving production, the latest production backup is restored into a scratch local database. The user decrypts it with their key; it never leaves their machine.
   - The migration is applied there, and the check is that every existing owner still passes `is_shop_owner` and gets the same `get_shop_report` totals as before.
   - This also serves as the pending restore drill.
7. **Production approval at a quiet hour.** Any problem is fixed forward with a new migration. Migrations stay append-only.

## Data and permissions

**New migration (next number after 0095):**
- enum `shop_member_role ('partner')`;
- table `shop_members` with:
  - `primary key (shop_id, user_id)`, foreign keys to `shops` and `profiles`;
  - `invited_by` nullable;
  - RLS on: members of a shop can read its members, and writes only go through the functions below.
- table `shop_member_events(id, shop_id, actor_user_id, target_user_id, action, role, created_at)` as the audit log. Actions: `invited`, `promoted`, `demoted`, `removed`, `left`. Read by partners only.
- `has_shop_role(shop_id uuid, roles shop_member_role[]) returns boolean`: stable, security definer, fixed search_path, false for anonymous users.
- `is_shop_owner(shop_id)` = `has_shop_role(shop_id, '{partner}')`.
- The backfill.
- The 16 direct `owner_user_id = auth.uid()` checks rewritten to `is_shop_owner`, each with `create or replace` keeping its signature.
- The places that find "the owner's shop" by `owner_user_id` (for example `get_my_shop`, report and payout functions) find it through `shop_members` instead: the shop where the caller is a partner. One account = one business still holds.

**Management functions** (security definer; callable by a partner of the shop; each writes a `shop_member_events` row):
- **`invite_partner(email)`:**
  - creates or reuses the account through the existing invite path (Edge Function with the service role, like `invite-professional`);
  - adds the `shop_members` row and sets the profile role to `owner`;
  - refuses an e-mail already tied to another business (new error code).
- **`promote_professional_to_partner(professional_id)`:**
  - the professional's account becomes a partner;
  - their `professionals` row stays, with "também atende" on.
- **`demote_partner(user_id)`:** the partner becomes staff. The account keeps or gets a linked `professionals` row, and the profile role becomes `professional`.
- **`remove_partner(user_id)`:** the partner loses access to the business. The account keeps its customer side, per the account-ownership rule.
- **`leave_business()`:** a partner removes themselves.
- **Last-partner guard:** demote, remove and leave fail with a new error code when they would leave the shop without a partner.

**Notifications:** every place that addresses the owner through `owner_user_id` addresses all partners instead (one row per partner). The dedupe keys stay per recipient.

**Edge Function:** `invite-professional` gains a `role` input (`professional` | `partner`), or a sibling `invite-partner` function is added. Choose the smaller change. The function checks that the caller is a partner (the same check as today). The e-mail is the existing invite e-mail with the partner wording.

## App

- **Equipe (owner area):**
  - a "Sócios" section lists the partners (name, e-mail, "você" on the caller);
  - "Convidar" asks the e-mail and the level: Sócio or Funcionário;
  - each partner row (except your own) has "Tornar funcionário" and "Remover";
  - each professional with an account has "Tornar sócio";
  - "Sair do negócio" on your own row;
  - every action opens the standard confirmation pop-up stating the effect;
  - the last-partner case shows the guard message instead of acting.
- **Partner account:** identical to the owner's today (same tabs and screens), including the "também atendo" toggle and its own professional agenda.
- **Privacy/account:**
  - the rule that the owner's account cannot be deleted in the app applies to every partner while they are a partner;
  - a partner who leaves or is removed can delete their account normally.
- **Copy** in pt, en and es. "Sócio" / "Partner" / "Socio".

## Out of scope

- The manager level. The model is ready for it: an enum value plus a review of the 106 `is_shop_owner` call sites by area.
- Moving staff into `shop_members`.
- Granular per-area permissions.
- Transferring "creator" (`owner_user_id`).

## Testing

**pgTAP:**
- the backfill gives every shop exactly one partner (its `owner_user_id`);
- equivalence of `is_shop_owner` before and after for owners, staff, customers and anonymous users;
- two partners have equal access to a sample of owner functions (report, payouts, services, packages);
- staff and customers have no partner access;
- each management function's happy path, permissions (non-partner gets an error) and audit row;
- the last-partner guard on demote, remove and leave;
- the one-business-per-account refusal;
- notifications fan out to all partners, and a single-partner shop gets exactly one recipient.

**Jest:**
- the Equipe partner section and its actions;
- the invite level choice;
- the confirmation pop-ups;
- the guard message;
- partner routing equals owner routing.

**Playwright** on Chromium, Firefox and WebKit:
- a partner invites a second partner, who signs in and sees the revenue;
- demote, then remove;
- the existing owner, staff and customer specs pass unchanged. This is the zero-impact check in the browser.

**Production rehearsal** (requirement 6) before the production approval.

## Delivery

- One PR from main, with a new migration (never a rewrite of 0001-0095).
- Order: dev deploy and the user's test, then the rehearsal on the restored production backup, then production approval at a quiet hour.
