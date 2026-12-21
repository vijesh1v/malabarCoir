-- Apply only to the designated non-production staging database.
-- Until separately provisioned, this service identity cannot log in.
begin;
create role malabar_demo_web nologin nosuperuser nocreatedb nocreaterole inherit nobypassrls;
grant malabar_preview to malabar_demo_web with inherit true, set false;
-- As defense in depth, the hosted role never sees non-fixture products.
create policy hosted_demo_only_fixtures on malabar.products as restrictive
  for select to malabar_demo_web using (left(id, 7) = 'sample-');
commit;
