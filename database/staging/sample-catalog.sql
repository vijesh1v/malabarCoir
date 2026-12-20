-- Opt-in only, for a disposable local database or designated staging project.
-- Stable fixture IDs and non-overwriting inserts make this safe to run twice.
begin;
insert into malabar.catalog_categories (id, name)
values ('sample-doormats', 'Sample Doormats'), ('sample-garden', 'Sample Garden Products')
on conflict (id) do nothing;
insert into malabar.products (id, category_id, sku, name, description, badge, position, active)
values
  ('sample-coir-mat', 'sample-doormats', 'DEMO-MAT-001', 'Sample Coir Doormat', 'Synthetic wholesale listing for quote testing.', 'Sample only', 0, true),
  ('sample-coir-liner', 'sample-garden', 'DEMO-GARDEN-001', 'Sample Coir Basket Liner', 'Synthetic catalog listing for staging.', 'Sample only', 1, true),
  ('sample-inactive-mat', 'sample-doormats', 'DEMO-MAT-002', 'Sample Hidden Doormat', 'Synthetic listing for visibility tests.', 'Sample only', 2, false)
on conflict (id) do nothing;
commit;
