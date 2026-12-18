# Part 1: shop profile (owner side)

Part of [the Zenc hub spec](../2026-12-17-hub-design.md).

### Screen

New owner screen `app/(owner)/shop-profile.tsx`, "Perfil do estabelecimento", in Gerenciar (add to `MANAGE_SCREENS`, parent `/manage`). Order:

1. Cover photo, with a preview of the hub card as it will look (photo, name, categories, district and city).
2. Logo (optional). Stored for later; not shown publicly.
3. Name (required, max 80).
4. Short description (optional, max 300, counter).
5. Categories (one or more), chips with the professional terms as helper text.
6. Address with CEP, phone, WhatsApp (moved from `shop.tsx`, same components and CEP lookup).
7. "Aparecer no hub" switch, default on.

`app/(owner)/shop.tsx` keeps week hours and breaks, closed dates, booking window and self-booking. New title: "Horários e agendamento". Its save writes hours, window and self-booking only; `updateShopContact` splits in two (profile fields, booking fields).

The slug never changes (no grant, and no field). Professionals do not see the screen.

### Photos

- Public bucket `shop-photos`, 2 MB, `image/jpeg|png|webp`.
- Paths: `<shop_id>/cover-<epoch>.jpg`, `<shop_id>/cover-thumb-<epoch>.jpg`, `<shop_id>/logo-<epoch>.png`. A new name per upload avoids stale CDN and browser caches; the client deletes the previous objects after saving.
- A photo is saved as soon as it is picked (as the person's avatar is), not by the screen's "Salvar". "Salvar" saves text, categories, the switch, address and contacts. The form loads once per shop, so the refetch after a photo does not discard typing.
- Resize before upload with `expo-image-manipulator` (already used for avatars): cover 1280x720, thumbnail 640x360, both JPEG 0.8. The logo is not cropped and not edited: its own proportions, largest side at most 1024, never enlarged, saved as PNG so transparency survives; a PNG over 2 MB is made smaller until it fits. Image transformations on the server are a paid Supabase feature, so the thumbnail is made on the device.
- The web image picker ignores `allowsEditing` and `aspect`, so the app must center-crop to 16:9 itself on every platform.

### Categories

A fixed list in app code (`src/features/directory/categories.ts`): key, translated name, search synonyms. Stored on the shop as `categories text[]` with a check against the same keys. Adding a category later is a migration that replaces the check, plus the list entry. These are unrelated to the owner's `service_categories`.

| key | name | terms (helper text and search synonyms) |
| --- | --- | --- |
| `barber` | Barbearia | barbeiro, corte, barba |
| `salon` | Salão de beleza | cabeleireiro, hair stylist, coloração, escova |
| `nails` | Unhas | manicure, pedicure, nail designer, alongamento |
| `lashes` | Cílios e sobrancelhas | lash designer, designer de sobrancelhas, extensão |
| `makeup` | Maquiagem | maquiador, make, noivas |
| `braids` | Tranças | trancista, box braids |
| `aesthetics` | Estética | esteticista, limpeza de pele |
| `waxing` | Depilação | depiladora, cera, laser |
| `spa` | Spa e massagem | massoterapeuta, relaxamento |

### Listing rule

A shop is **listed** when all hold: `setup_completed_at` is set, `cover_path` is set, `categories` is not empty, `hub_visible` is true. One SQL function `is_shop_listed(shops)` is the only definition (used by the hub RPCs).

While `hub_visible` is on and something is missing, the profile screen and Gerenciar show what is missing with a button to the screen. With the switch off, nothing is shown.

Because Part 1 ships before the hub, the notice must not claim the shop is visible. copy: "Em breve o Zenc terá uma página onde clientes encontram estabelecimentos. Para aparecer nela, falta: foto, categoria." (plus "terminar a configuração" while the setup is open). When complete: "Perfil pronto para a página de estabelecimentos." Part 4 changes it to "Seu estabelecimento aparece em zencpro.app".

### Setup

Still 5 steps. "details" opens `/shop-profile`, "hours" opens `/shop` (`app/(owner)/setup.tsx:70,73`). `useFromSetup().returnToSetup` works on both. Photo and category are not in `shop_setup_missing`: nothing changes there.

### Data: `0114_shop_profile.sql`

```
alter table public.shops
  add column description text,            -- check char_length <= 300
  add column categories text[] not null default '{}',  -- check <@ the fixed keys
  add column cover_path text,
  add column cover_thumb_path text,
  add column logo_path text,
  add column hub_visible boolean not null default true,
  add constraint shops_name_len check (char_length(name) <= 80) not valid;  -- a long legacy name must not fail the deploy
-- each path column: check (path is null or path like id::text || '/%')
grant select (description, categories, cover_path, cover_thumb_path, logo_path, hub_visible) ... to anon, authenticated;
grant update (same columns) ... to authenticated;   -- shops_update_owner already limits the rows
create function public.is_shop_listed(public.shops) returns boolean ...;
insert into storage.buckets ('shop-photos', public, 2097152, jpeg/png/webp);
-- storage.objects policies for authenticated, bucket 'shop-photos': select, insert, update, delete where
--   public.owns_shop_folder(name): security definer, compares the first folder as TEXT with shops.id and checks
--   is_shop_owner, so a stray folder name is refused instead of raising a uuid cast error
```

Public reading goes through the bucket's public URL, so `anon` needs no storage policy.

### Tests

- pgTAP: owner and partner write every new column; professional and customer cannot; check constraints (description length, unknown category, foreign path); storage policies (own folder allowed, another shop's folder refused, professional refused); `is_shop_listed` truth table.
- Jest: profile screen (load, save, validation, CEP, switch), crop and resize sizes, missing-items notice including switch off, shop screen no longer writing contact.
- e2e: owner fills the profile; setup "details" goes and returns; existing `owner-shop`, `owner-setup-return`, `booking-window`, `self-booking-off` specs adjusted to the split.

### State of the work (2026-12-17)

Part 1 was started and stopped for spec-only work: one WIP commit on `feat-shop-profile` (not pushed). Done: the plan, `0114` with pgTAP `094` (28 assertions passed on a scratch database; the dev database was not touched), categories, the missing-items rule, photo helpers, the API split and translations, each with passing unit tests, and the new screen. Not done: `shop.tsx` still imports the removed `updateShopContact` (so `tsc` fails), no wiring (routes, Gerenciar, setup), the screen's test never completed a run, no e2e. Part 1 touches no customer code, so Part 2 does not change it.

