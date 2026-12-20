-- Staging-only permissions. Login credentials are provisioned separately.
begin;

create role malabar_preview nologin nosuperuser nocreatedb nocreaterole noinherit nobypassrls;

alter table malabar.quotes
  add column verification_mode text not null default 'verified'
    check (verification_mode in ('verified', 'local-demo')),
  add constraint local_demo_requires_fictional_contacts check (
    verification_mode <> 'local-demo' or
    (split_part(email, '@', 2) ~ '[.]test$' and phone ~ '^\+120255501[0-9]{2}$')
  );

grant usage on schema malabar to malabar_preview;

grant select (id, name) on malabar.catalog_categories to malabar_preview;
create policy preview_catalog_categories on malabar.catalog_categories
  for select to malabar_preview using (true);

grant select (id, category_id, sku, name, description, badge, illustration, position, active)
  on malabar.products to malabar_preview;
create policy preview_active_products on malabar.products
  for select to malabar_preview using (active);

grant insert (
  id, company, contact, email, phone, product_id, product_name, sku_snapshot,
  quantity, unit, destination, message, email_verified_at, phone_verified_at,
  consented_at, verification_mode
) on malabar.quotes to malabar_preview;
create policy preview_insert_quotes on malabar.quotes for insert to malabar_preview
  with check (
    verification_mode = 'local-demo' and exists (
      select 1 from malabar.products p
      where p.id = product_id and p.active and p.name = product_name
        and p.sku is not distinct from sku_snapshot
    )
  );

commit;
