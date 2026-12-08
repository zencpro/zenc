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

-- The pair keeps a service inside its own shop's categories; deleting a category only empties the column.
alter table public.services add column category_id uuid;
alter table public.services add constraint services_category_fkey
  foreign key (shop_id, category_id) references public.service_categories (shop_id, id) on delete set null (category_id);
create index services_category_idx on public.services (shop_id, category_id);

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
