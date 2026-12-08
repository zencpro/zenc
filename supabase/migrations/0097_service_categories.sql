create table public.service_categories (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops (id) on delete restrict,
  name text not null,
  position integer not null default 0,
  created_at timestamptz not null default now(),
  constraint service_categories_name_not_blank check (btrim(name) <> ''),
  constraint service_categories_name_length check (char_length(name) <= 40),
  constraint service_categories_shop_id_id_key unique (shop_id, id)
);
create unique index service_categories_shop_name_key on public.service_categories (shop_id, lower(btrim(name)));

revoke all on table public.service_categories from anon, authenticated;
grant select on table public.service_categories to anon, authenticated;
grant insert, update, delete on table public.service_categories to authenticated;
alter table public.service_categories enable row level security;

create policy "service_categories_select_all" on public.service_categories for select to anon, authenticated using (true);
create policy "service_categories_insert_owner" on public.service_categories for insert to authenticated with check (public.is_shop_owner(shop_id));
create policy "service_categories_update_owner" on public.service_categories for update to authenticated using (public.is_shop_owner(shop_id)) with check (public.is_shop_owner(shop_id));
create policy "service_categories_delete_owner" on public.service_categories for delete to authenticated using (public.is_shop_owner(shop_id));

create function public.reorder_service_categories(target_shop_id uuid, ordered_ids uuid[])
returns void
language sql
security invoker
set search_path = pg_catalog, public, pg_temp
as $$
  update public.service_categories c set position = o.ord
  from unnest(ordered_ids) with ordinality as o(id, ord)
  where c.id = o.id and c.shop_id = target_shop_id;
$$;
revoke all on function public.reorder_service_categories(uuid, uuid[]) from public, anon;
grant execute on function public.reorder_service_categories(uuid, uuid[]) to authenticated;

-- A service can sit in several categories ("Corte + barba"). The pairs keep both ends in the same shop, and deleting
-- either end removes only the link.
create table public.service_category_links (
  shop_id uuid not null,
  service_id uuid not null,
  category_id uuid not null,
  primary key (service_id, category_id),
  constraint service_category_links_service_fkey foreign key (shop_id, service_id) references public.services (shop_id, id) on delete cascade,
  constraint service_category_links_category_fkey foreign key (shop_id, category_id) references public.service_categories (shop_id, id) on delete cascade
);
create index service_category_links_category_idx on public.service_category_links (shop_id, category_id);

revoke all on table public.service_category_links from anon, authenticated;
grant select on table public.service_category_links to anon, authenticated;
grant insert, delete on table public.service_category_links to authenticated;
alter table public.service_category_links enable row level security;

create policy "service_category_links_select_all" on public.service_category_links for select to anon, authenticated using (true);
create policy "service_category_links_insert_owner" on public.service_category_links for insert to authenticated with check (public.is_shop_owner(shop_id));
create policy "service_category_links_delete_owner" on public.service_category_links for delete to authenticated using (public.is_shop_owner(shop_id));

-- The whole list of a service at once, in one transaction. Security invoker: the owner policies apply.
create function public.set_service_categories(target_service_id uuid, category_ids uuid[])
returns void
language sql
security invoker
set search_path = pg_catalog, public, pg_temp
as $$
  delete from public.service_category_links where service_id = target_service_id and category_id <> all (category_ids);
  insert into public.service_category_links (shop_id, service_id, category_id)
  select s.shop_id, s.id, chosen.id from public.services s, unnest(category_ids) as chosen(id) where s.id = target_service_id
  on conflict (service_id, category_id) do nothing;
$$;
revoke all on function public.set_service_categories(uuid, uuid[]) from public, anon;
grant execute on function public.set_service_categories(uuid, uuid[]) to authenticated;
