-- Service packages (pacotes): a set of services with quantities for one total price. The business defines the catalogue; a sold package
-- (customer_packages) snapshots name, price and validity and keeps its own items with their exact shares of the total.
-- Writes and reads go through security definer functions (later migrations); the tables are RLS-on with no client privileges, like the plan tables.
create type public.package_status as enum ('pending', 'active', 'completed', 'ended', 'expired');

create table public.packages (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops (id),
  name text not null check (btrim(name) <> '' and char_length(name) <= 60),
  description text check (description is null or char_length(description) <= 300),
  price_cents integer not null check (price_cents >= 0),
  validity_days integer check (validity_days is null or validity_days between 1 and 730),
  active boolean not null default true,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  unique (shop_id, id)
);

create table public.package_items (
  package_id uuid not null,
  shop_id uuid not null,
  service_id uuid not null,
  quantity integer not null check (quantity between 1 and 50),
  primary key (package_id, service_id),
  foreign key (shop_id, package_id) references public.packages (shop_id, id) on delete cascade,
  foreign key (shop_id, service_id) references public.services (shop_id, id) on delete restrict
);

create table public.customer_packages (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops (id),
  customer_id uuid not null,
  package_id uuid,
  name text not null check (btrim(name) <> ''),
  price_cents integer not null check (price_cents >= 0),
  validity_days integer check (validity_days is null or validity_days between 1 and 730),
  status public.package_status not null default 'pending',
  activated_at timestamptz,
  expires_on date,
  paid_at timestamptz,
  ended_at timestamptz,
  ended_by uuid references auth.users (id),
  sold_by_user_id uuid references auth.users (id),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  unique (shop_id, id),
  foreign key (shop_id, customer_id) references public.customers (shop_id, id) on delete restrict,
  foreign key (shop_id, package_id) references public.packages (shop_id, id) on delete set null (package_id)
);

create table public.customer_package_items (
  id uuid primary key default gen_random_uuid(),
  customer_package_id uuid not null,
  shop_id uuid not null,
  service_id uuid not null,
  quantity integer not null check (quantity between 1 and 50),
  -- The item's exact share of the package total (the shares of all items sum to the total) and its floor per unit, for display.
  item_total_cents integer not null check (item_total_cents >= 0),
  unit_share_cents integer not null check (unit_share_cents >= 0),
  unique (customer_package_id, service_id),
  foreign key (shop_id, customer_package_id) references public.customer_packages (shop_id, id) on delete cascade,
  foreign key (shop_id, service_id) references public.services (shop_id, id) on delete restrict
);

alter table public.appointments add column customer_package_item_id uuid references public.customer_package_items (id) on delete restrict;
create index appointments_package_item_idx on public.appointments (customer_package_item_id) where customer_package_item_id is not null;
create index customer_packages_customer_idx on public.customer_packages (shop_id, customer_id, status);
-- One pending request per customer and catalogue package.
create unique index customer_packages_one_pending on public.customer_packages (customer_id, package_id) where status = 'pending' and package_id is not null;

alter table public.packages enable row level security;
alter table public.package_items enable row level security;
alter table public.customer_packages enable row level security;
alter table public.customer_package_items enable row level security;
revoke all on table public.packages, public.package_items, public.customer_packages, public.customer_package_items from anon, authenticated;
