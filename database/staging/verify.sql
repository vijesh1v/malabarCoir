-- Run only in a disposable PostgreSQL database after the migration and sample seed.
-- Tested writes are rolled back.
begin;
do $checks$
begin
  if (select count(*) from malabar.products where id like 'sample-%') <> 3
     or (select count(*) from malabar.products where id like 'sample-%' and active) <> 2 then
    raise exception 'Unexpected sample catalog counts';
  end if;
  if exists (select 1 from malabar.quotes) then
    raise exception 'Expected an empty disposable quotes table';
  end if;
  if (select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='malabar' and c.relname in ('quotes','products','catalog_categories')
      and c.relrowsecurity) <> 3 then
    raise exception 'RLS is not enabled on every staging table';
  end if;
  if exists (select 1 from pg_roles r where r.rolname in ('anon','authenticated','service_role')
      and (has_schema_privilege(r.oid, 'malabar', 'USAGE')
        or has_table_privilege(r.oid, 'malabar.quotes', 'SELECT,INSERT,UPDATE,DELETE'))) then
    raise exception 'An API role has direct quote access';
  end if;
  begin
    insert into malabar.catalog_categories (id,name) values ('sample-duplicate','sAmPlE dOoRmAtS');
    raise exception 'Case-insensitive duplicate category was accepted';
  exception when unique_violation then null;
  end;
  begin
    insert into malabar.products (id,category_id,sku,name)
    values ('sample-duplicate','sample-doormats','demo-mat-001','Duplicate SKU');
    raise exception 'Case-insensitive duplicate SKU was accepted';
  exception when unique_violation then null;
  end;
  begin
    insert into malabar.quotes
      (id,company,contact,email,phone,product_id,product_name,quantity,unit,destination,email_verified_at,phone_verified_at,consented_at)
    values ('test-invalid','Sample Company','Sample Buyer','buyer@example.test','+12025550123',
      'sample-coir-mat','Sample Coir Doormat',1,'pieces','Test destination',now(),null,now());
    raise exception 'Quote without phone verification was accepted';
  exception when not_null_violation then null;
  end;
  insert into malabar.quotes
    (id,company,contact,email,phone,product_id,product_name,sku_snapshot,quantity,unit,destination,email_verified_at,phone_verified_at,consented_at)
  values ('test-rfq','Sample Company','Sample Buyer','buyer@example.test','+12025550123',
    'sample-coir-mat','Sample Coir Doormat','DEMO-MAT-001',10,'pieces','Test destination',now(),now(),now());
  begin
    update malabar.quotes set quantity=1000001 where id='test-rfq';
    raise exception 'An above-limit quantity was accepted';
  exception when check_violation then null;
  end;
  delete from malabar.products where id='sample-coir-mat';
  if not exists (select 1 from malabar.quotes where id='test-rfq' and product_id is null
      and product_name='Sample Coir Doormat' and sku_snapshot='DEMO-MAT-001') then
    raise exception 'Quote lost its product snapshot';
  end if;
end
$checks$;
rollback;
