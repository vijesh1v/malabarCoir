-- Staging-only immutable staff review decisions for fictional demo RFQs.
begin;

create role malabar_demo_staff nologin nosuperuser nocreatedb nocreaterole noinherit nobypassrls;
grant usage on schema malabar to malabar_demo_staff;

-- Use an independent, explicit decision rather than changing the RFQ lifecycle,
-- which will later include pricing and buyer acceptance.
create table malabar.staff_quote_decisions (
  quote_id text primary key references malabar.quotes(id),
  decision text not null check (decision in ('accepted', 'declined')),
  decided_at timestamptz not null default transaction_timestamp()
);
alter table malabar.staff_quote_decisions enable row level security;
revoke all on malabar.staff_quote_decisions from public;
do $block$
declare role_name text;
begin
  foreach role_name in array array['anon', 'authenticated', 'service_role'] loop
    if exists (select 1 from pg_roles where rolname = role_name) then
      execute format('revoke all on malabar.staff_quote_decisions from %I', role_name);
    end if;
  end loop;
end
$block$;

grant select (id, created_at, company, contact, email, phone, product_id, product_name,
  sku_snapshot, quantity, unit, destination, message, verification_mode)
  on malabar.quotes to malabar_demo_staff;
create policy staff_fixture_quotes on malabar.quotes for select to malabar_demo_staff
  using (verification_mode = 'local-demo' and left(product_id, 7) = 'sample-'
    and split_part(email, '@', 2) ~ '[.]test$' and phone ~ '^\+120255501[0-9]{2}$');
create policy staff_only_fixture_quotes on malabar.quotes as restrictive for select to malabar_demo_staff
  using (verification_mode = 'local-demo' and left(product_id, 7) = 'sample-'
    and split_part(email, '@', 2) ~ '[.]test$' and phone ~ '^\+120255501[0-9]{2}$');

grant select (quote_id, decision, decided_at), insert (quote_id, decision)
  on malabar.staff_quote_decisions to malabar_demo_staff;
create policy staff_read_decisions on malabar.staff_quote_decisions for select to malabar_demo_staff
  using (exists (select 1 from malabar.quotes q where q.id = quote_id));
create policy staff_insert_decisions on malabar.staff_quote_decisions for insert to malabar_demo_staff
  with check (exists (select 1 from malabar.quotes q where q.id = quote_id));
commit;
