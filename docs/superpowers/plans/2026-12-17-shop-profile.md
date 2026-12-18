# Shop Profile (hub, Part 1) Implementation Plan

**Goal:** owners and partners edit the public profile of their business (cover, logo, name, description, categories, address, contacts, "Aparecer no hub"), ahead of the hub.

**Spec:** docs/superpowers/specs/2026-12-17-hub-design.md, Part 1.

**Checked against the code (no decision changes):**
- `shops_update_owner` already limits updates to owner and partners; `name`, address, phone, whatsapp already have column grants; `slug` has none.
- `shop_setup_missing` 'details' needs name, phone or whatsapp, CEP, street: all move to the new screen, so no SQL change to setup.
- `updateShopContact` has one caller (`app/(owner)/shop.tsx:150`) and splits in two.
- The web image picker ignores `aspect`, so the crop is done with `expo-image-manipulator`.
- Existing names are short (max 9 locally); `shops_name_len` is added `not valid` so a long legacy name cannot fail the deploy.

## Tasks

1. **`0114_shop_profile.sql` + `supabase/tests/094_shop_profile.sql`** (pgTAP first): columns, checks, grants, `is_shop_listed(public.shops)`, bucket `shop-photos` and its policies.
2. **Pure logic** (`tests/unit/shop-profile-lib.test.ts` first): `src/features/directory/categories.ts` (keys + Portuguese search terms), `src/features/directory/hub-missing.ts` (`hubMissing(shop)`: "setup" | "photo" | "category"; empty when hidden), `src/features/shops/shop-photos.ts` (`centerCrop`, `photoPath`, `processPhoto`, `uploadShopPhoto`, `shopPhotoUrl`).
3. **API** (`tests/unit/shop-profile-api.test.ts` first): `PublicShop` gains `description, categories, coverPath, coverThumbPath, logoPath, hubVisible`; `updateShopProfile` and `updateShopBooking` replace `updateShopContact`.
4. **Screen** (`tests/unit/shop-profile-screen.test.ts` first): `app/(owner)/shop-profile.tsx` with `HubMissingNotice`, i18n `owner.profile.*` and `directory.*` (pt, es, en). The logo field says it is kept for later and customers do not see it yet. Saving returns to `/setup` when opened from it.
5. **Split and wiring**: `shop.tsx` keeps hours, closed dates, window, self-booking ("Horários e agendamento"); `manage.tsx` item and notice; `setup.tsx` "details" → `/shop-profile`; `_layout.tsx` `MANAGE_SCREENS`; `parents.ts`; existing unit and e2e specs.
6. **e2e** `tests/e2e/shop-profile.web.spec.ts`, screenshots, computed CSS, gates.
