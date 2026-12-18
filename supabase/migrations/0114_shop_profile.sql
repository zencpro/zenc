-- Zenc hub, part 1: the public profile of a business (cover, logo, description, categories, "Aparecer no hub") and the bucket for its photos.
-- Readable by everyone (the hub and the visitor page), written by the owner and partners only (shops_update_owner limits the rows).

alter table public.shops
  add column description text,
  add column categories text[] not null default '{}',
  add column cover_path text,
  add column cover_thumb_path text,
  add column logo_path text,
  add column hub_visible boolean not null default true,
  add constraint shops_description_len check (description is null or char_length(description) <= 300),
  -- The fixed Zenc list (src/features/directory/categories.ts). A new category replaces this check.
  add constraint shops_categories_known check (categories <@ array['barber', 'salon', 'nails', 'lashes', 'makeup', 'braids', 'aesthetics', 'waxing', 'spa']::text[]),
  -- A shop may only point at photos in its own folder.
  add constraint shops_cover_path_own check (cover_path is null or cover_path like id::text || '/%'),
  add constraint shops_cover_thumb_path_own check (cover_thumb_path is null or cover_thumb_path like id::text || '/%'),
  add constraint shops_logo_path_own check (logo_path is null or logo_path like id::text || '/%');

-- not valid: applies to every new write without failing the deploy on a long name already stored.
alter table public.shops add constraint shops_name_len check (char_length(name) <= 80) not valid;

grant select (description, categories, cover_path, cover_thumb_path, logo_path, hub_visible) on table public.shops to anon, authenticated;
grant update (description, categories, cover_path, cover_thumb_path, logo_path, hub_visible) on table public.shops to authenticated;

-- The one definition of "appears in the hub".
create function public.is_shop_listed(shop public.shops)
returns boolean
language sql
immutable
set search_path = pg_catalog, public, pg_temp
as $$
  select (shop).setup_completed_at is not null and (shop).cover_path is not null and cardinality((shop).categories) > 0 and (shop).hub_visible;
$$;

revoke all on function public.is_shop_listed(public.shops) from public, anon, authenticated;

-- Public bucket: the photos are read through its public address. Writes need the policies below.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('shop-photos', 'shop-photos', true, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

-- The first folder of a path is the shop id; compared as text so a stray folder name is refused instead of raising a cast error.
create function public.owns_shop_folder(object_name text)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select exists (select 1 from public.shops s where s.id::text = split_part(object_name, '/', 1) and public.is_shop_owner(s.id));
$$;

revoke all on function public.owns_shop_folder(text) from public, anon;
grant execute on function public.owns_shop_folder(text) to authenticated;

create policy "shop_photos_select_own" on storage.objects
for select to authenticated using (bucket_id = 'shop-photos' and public.owns_shop_folder(name));

create policy "shop_photos_insert_own" on storage.objects
for insert to authenticated with check (bucket_id = 'shop-photos' and public.owns_shop_folder(name));

create policy "shop_photos_update_own" on storage.objects
for update to authenticated
using (bucket_id = 'shop-photos' and public.owns_shop_folder(name))
with check (bucket_id = 'shop-photos' and public.owns_shop_folder(name));

create policy "shop_photos_delete_own" on storage.objects
for delete to authenticated using (bucket_id = 'shop-photos' and public.owns_shop_folder(name));
