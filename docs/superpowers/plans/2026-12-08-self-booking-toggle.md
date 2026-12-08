# Self-booking switch Implementation Plan

> **For agentic workers:** implement inline, one task at a time, test first. Steps use checkbox syntax.

**Goal:** a business can turn customer self-booking off.

**Architecture:** a boolean on `shops`, one trigger function that refuses customer bookings, moves and plan requests, and one notice component the customer screens show instead of the booking controls.

**Spec:** `docs/superpowers/specs/2026-12-08-self-booking-toggle-design.md`

## Global constraints

- Default true; no change for a business that does not touch it.
- Never `db reset`. Migration `0100_self_booking.sql` (0096-0099 belong to blocks A-C), pgTAP `082_self_booking.sql`.
- pt, en, es. Say "estabelecimento".

### Task 1: database

**Files:** `supabase/migrations/0100_self_booking.sql`, `supabase/tests/082_self_booking.sql`.

- [ ] Failing pgTAP (on a scratch database): default true; off: `book_appointment` as customer, `book_package_item` as customer, `request_package` (and no package row left), `reschedule_appointment` as customer, `request_recurrence` refused with P0057; owner books, professional books, owner and professional reschedule, customer cancels; on again: customer books and reschedules; anon reads the column; customer cannot update it; owner can.
- [ ] Migration:

```sql
alter table public.shops add column self_booking_enabled boolean not null default true;
grant select (self_booking_enabled) on public.shops to anon, authenticated;
grant update (self_booking_enabled) on public.shops to authenticated;

create function public.enforce_self_booking() returns trigger
language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
begin
  if tg_table_name = 'appointments' then
    if tg_op = 'INSERT' then
      if new.source <> 'customer' then return new; end if;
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
```

- [ ] Commit `feat(db): a business can turn customer self-booking off`.

### Task 2: client data and the owner's switch

**Files:** `src/features/shops/api.ts` (`PublicShop.selfBooking: boolean`, column in `PUBLIC_SHOP_COLUMNS`, `updateShopContact(..., { selfBooking?: boolean })`), `src/lib/errors/domain-errors.ts` (`P0057`), new `src/features/shops/SelfBookingCard.tsx`, `app/(owner)/shop.tsx`, locales (`owner.shop.selfBooking.title` "Clientes podem agendar pelo app", `.hint`, `errors.codes.SELF_BOOKING_OFF`, `shop.bookedByBusiness`); tests `tests/unit/self-booking-owner.test.ts`.

- [ ] Failing tests: a row without the column or with true is `selfBooking: true`, false is false; update sends `self_booking_enabled`; the shop screen shows the switch with the saved value and Save sends it.
- [ ] Implement, pass, commit `feat(owner): switch for customer self-booking`.

### Task 3: what the customer sees

**Files:** new `src/features/shops/SelfBookingOff.tsx` (`SelfBookingOffNotice()` and `SelfBookingGate({ children })`, reading `useOptionalCurrentShop`), `app/(customer)/(tabs)/home.tsx`, `book/_layout.tsx`, `appointments.tsx`, `app/(customer)/reschedule.tsx`, `me/packages.tsx`, `me/package-request.tsx`, `me/package-book.tsx`, `me/recurrence.tsx`, `src/features/packages/customer/CustomerPackageScreen.tsx`, `app/(auth)/login.tsx`; test `tests/unit/self-booking-customer.test.ts`.

- [ ] Failing tests: off: home shows the notice and no "Agendar"; Agendar tab and the request/booking routes show the notice instead of their content; appointments keep cancel and lose reschedule/book again; Pacotes has no "Solicitar"; Planos has no request/change; login shows notice and business card. On: all as before.
- [ ] Implement, pass, commit `feat(customer): the business books when self-booking is off`.

### Task 4: Playwright

**Files:** `tests/e2e/self-booking-off.web.spec.ts`.

- [ ] The owner turns it off (PATCH carries `self_booking_enabled: false`); a customer sees the message on the link page, home and Agendar, cannot reschedule, can cancel.
- [ ] Commit `test(e2e): self-booking off`.

## Gates

`npx tsc --noEmit`, `npx eslint .`, `npx jest`, `npm run test:db` against main's exact failures, clean database (only 014/019/050/065/070), Playwright, screenshots of the new UI.

## Self-review

Spec sections: setting T1/T2, when off T3, link page T3, setup (no change: `ShopGate` runs first), server T1.
