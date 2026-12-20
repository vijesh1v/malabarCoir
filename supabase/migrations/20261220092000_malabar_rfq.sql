-- RFQ-only foundation. Apply once via the migration runner in a fresh staging project.
begin;

create schema malabar;
revoke all on schema malabar from public;

create table malabar.catalog_categories (
  id text primary key check (id ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null check (length(btrim(name)) between 1 and 120)
);
create unique index catalog_category_name_ci on malabar.catalog_categories (lower(name));

create table malabar.products (
  id text primary key,
  category_id text not null references malabar.catalog_categories(id),
  sku text check (sku is null or length(btrim(sku)) between 1 and 80),
  name text not null check (length(btrim(name)) between 1 and 180),
  description text not null default '',
  badge text not null default '',
  illustration text,
  position integer not null default 0 check (position >= 0),
  active boolean not null default true
);
create unique index products_sku_ci on malabar.products (lower(sku)) where sku is not null;
create index products_category on malabar.products (category_id, position, id);

create table malabar.quotes (
  id text primary key,
  created_at timestamptz not null default now(),
  status text not null default 'new' check (status in ('new', 'reviewing', 'closed')),
  company text not null check (length(btrim(company)) between 1 and 120),
  contact text not null check (length(btrim(contact)) between 1 and 100),
  email text not null check (length(email) between 3 and 254 and email = btrim(email) and email ~ '^[^@[:space:]]+@[^@[:space:]]+$' and split_part(email, '@', 2) = lower(split_part(email, '@', 2))),
  phone text not null check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  -- The catalog link is nullable on deletion; buyer-facing snapshots stay intact.
  product_id text references malabar.products(id) on delete set null,
  product_name text not null check (length(btrim(product_name)) between 1 and 180),
  sku_snapshot text,
  quantity integer not null check (quantity between 1 and 1000000),
  unit text not null check (unit in ('pieces', 'cartons', 'kilograms', 'pallets')),
  destination text not null check (length(btrim(destination)) between 1 and 120),
  message text not null default '' check (length(message) <= 1200),
  email_verified_at timestamptz not null,
  phone_verified_at timestamptz not null,
  consented_at timestamptz not null,
  check (email_verified_at <= created_at and phone_verified_at <= created_at and consented_at <= created_at)
);
create index quotes_created on malabar.quotes (created_at desc, id desc);
create index quotes_product on malabar.quotes (product_id) where product_id is not null;

alter table malabar.catalog_categories enable row level security;
alter table malabar.products enable row level security;
alter table malabar.quotes enable row level security;
revoke all on all tables in schema malabar from public;

-- No browser role, API policy, or runtime credentials are provisioned here.
-- Explicitly remove API-role grants if this database has inherited default grants.
do $block$
declare role_name text;
begin
  foreach role_name in array array['anon', 'authenticated', 'service_role'] loop
    if exists (select 1 from pg_roles where rolname = role_name) then
      execute format('revoke all on schema malabar from %I', role_name);
      execute format('revoke all on all tables in schema malabar from %I', role_name);
    end if;
  end loop;
end
$block$;

commit;
