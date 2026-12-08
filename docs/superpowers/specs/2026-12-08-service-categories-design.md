# Service categories and who does what

Block B of the 2026-12-08 feedback. Decisions approved by the user; checked against the code on `origin/main` (bd5dab1).

## Problem

The services of a business are one flat list everywhere. The owner cannot organise them, cannot see who does each one, and cannot tell that a service has nobody to do it.

## Decided on 2026-12-08 (B1 and B2, approved as recommended)

- **B1 — other service pickers.** The approved list is: owner Serviços, owner professional profile, customer booking, owner booking, staff booking. Four other places also pick a service: the professional's own "Meus serviços" (`app/(professional)/my-profile/services.tsx`), the package form (`app/(owner)/package-form.tsx`), the plan form (`app/(owner)/recurrence-plan-form.tsx`) and the package booking step (`src/features/packages/BookingSteps.tsx`). Approved: group the first three too (they list the catalogue), leave the package booking step as is (it lists only the package's few services).
- **B2 — a lone "Outros".** The shop has categories, but nothing in this list is in one (say, a professional who only does uncategorized services). Approved: no header, the list looks as today.

## 1. Categories (data)

New table `service_categories (id, shop_id, name, position, created_at)`:

- name not blank, at most 40 characters, unique per shop ignoring case and surrounding spaces;
- `services.category_id`, optional. The foreign key is `(shop_id, category_id)`, so a service can only use its own shop's category, and `on delete set null (category_id)`: deleting a category never deletes a service;
- read: `anon` and `authenticated`, all rows. Services are already public this way (`services_select_public_active`, migration 0006), and a category is just a label;
- write (insert, update, delete): the shop's owner only;
- order: `position`, then name. `reorder_service_categories(shop_id, ids[])` writes the whole order at once (security invoker, so the owner policy applies).

## 2. Managing categories

A "Categorias" button on the owner Serviços screen opens a new screen, `/service-categories`:

- a name field and "Adicionar" (new categories go last);
- one row per category: name, number of services, ↑ and ↓ (the first has no ↑, the last no ↓), "Renomear", "Excluir";
- "Renomear" opens a floating window (centred card, X top right, tap outside closes);
- "Excluir" asks first, with the existing `ConfirmDialog`: "N serviços vão para Outros." (singular for one; "Nenhum serviço usa esta categoria." for zero). N counts archived services too, since the owner's list shows them;
- a name already in use shows "Já existe uma categoria com esse nome.".

## 3. Category on a service

The service form gets a "Categoria" field showing the current one or "Sem categoria". It opens a floating window with "Sem categoria", the categories in order, and a "Nova categoria" field with "Criar" (creates it and selects it). The choice is saved with the rest of the form.

## 4. Grouped lists

One pure function groups any list by service id; one small component draws the headers. Rules:

- categories in the owner's order, only those that have something in this list;
- the rest last, under "Outros";
- inside a section, the order the list already had;
- no categories at all (or B2): no headers, exactly as today;
- if the categories cannot be loaded, the list shows ungrouped. Categories never block a booking.

Places: owner Serviços; owner professional profile; customer booking service step; owner booking service step; staff booking service step; plus B1.

## 5. Owner professional profile

"Serviços e preços" splits in two, each grouped:

- **Oferece**: name, price and duration (with the professional's overrides), "Editar preço/duração" and "Remover", as today. Empty: "Ainda não oferece nenhum serviço.";
- **Não oferece**: the other active services, with "Oferecer". Hidden when empty.

## 6. "Feito por" on the owner Serviços list

Each active service card shows small avatars and "Feito por: Ana, João": the active professionals with an active `professional_services` row for it. When there is none, a highlighted "Nenhum profissional faz este serviço". Archived services show neither.

That row is the whole booking rule (`book_appointment_internal`, `get_available_slots`, `resolve_effective_service` all check `professional_services.active` and `professionals.active`). `is_standard` is not consulted when booking: it only creates or reactivates those rows through the triggers of migration 0035. So the owner can remove a standard service from one professional, and "Feito por" must follow the row, not the flag.

## What stays ungrouped

Revenue's "by service" chart and both CSV exports (they rank by money or count), the professional's earnings, appointment cards, notifications, package cards and details, monthly customers.

## Out of scope

Categories per professional, icons or colours, a category filter for customers, drag to reorder.

## Order of work and other blocks

No functional dependency on block A (booking with less friction), but both edit `app/(owner)/appointment-form.tsx`, `ProfessionalBookFlow.tsx` and the three locale files, and block A already uses migration 0096 (applied to the local database). This block uses **0097** and pgTAP **080**, and should be implemented on top of A once it is in main.

## Found on the way (not fixed here)

- `list_my_service_options` (0035) reports a standard service as enabled even when the owner removed it from that professional, so "Meus serviços" shows "Padrão" for something that cannot be booked.
- The customer and owner booking list services in the order of the `professional_services` ids, which looks random. Kept, as decided.

## Tests

- pgTAP 080: who reads and writes; unique and blank names; a foreign shop's category refused; delete empties the service's category; reorder, including another owner's call changing nothing.
- Jest: grouping (order, "Outros", no headers); management screen (create, duplicate, rename, delete text and confirm, ↑↓); form field; Oferece / Não oferece; "Feito por" and the warning; headers in the three booking flows.
- Playwright: the owner creates a category and puts a service in it; the customer booking shows the section.

## Revision 2026-12-08: multi-category

User decision after the phone test: a service can belong to **several** categories ("Corte + barba" shows under "Corte" and "Barba"). This replaces the single category of sections 1, 3 and 4 and the delete text of section 2.

- **Data:** `services.category_id` is gone. `service_category_links (shop_id, service_id, category_id)`, primary key `(service_id, category_id)`, foreign keys `(shop_id, service_id)` and `(shop_id, category_id)` with `on delete cascade`, so both ends are in the same shop and deleting either removes only the link. Read by everyone, inserted and deleted by the owner. `set_service_categories(service_id, category_ids[])` (security invoker) replaces a service's links in one transaction. Migration 0097 is rewritten in place (not on any hosted database).
- **Booking lists** (customer, owner and staff booking): the service appears in **every** section of its categories.
- **Management lists** (owner Serviços, professional profile Oferece / Não oferece, Meus serviços, package and plan forms): the service appears **once**, in the section of its first category in the owner's order, with a tag for each of its categories. No category: "Outros", no tags.
- **Service form:** the pop-up is a multi-select (tap to toggle, ✓). Each tap counts at once; "Concluir", the X or a tap outside keeps the selection. The field shows "Corte, Barba" or "Sem categoria". A category created there starts selected and the pop-up stays open. The choice is saved with the form; if a **new** service is created but its categories fail to save, the screen says so (the owner edits the service), instead of letting a second tap create a duplicate.
- **Delete confirmation:** how many services lose the category and how many of those end up in "Outros".

