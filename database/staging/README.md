# Malabar Coirs · PostgreSQL staging foundation

This branch starts a quote-only migration. It does not change the existing
SQLite application, demo scripts, or production settings. No Supabase project
or hosted storefront is created by this branch.

## What is ready

- `supabase/migrations/20261220092000_malabar_rfq.sql` creates the private
  `malabar` schema with categories, products, and quote requests.
- `database/staging/sample-catalog.sql` optionally seeds two fictional
  categories and three fictional products. It does not insert quotes, staff
  accounts, buyer accounts, prices, or credentials.
- `database/staging/verify.sql` checks the sample catalog, case-insensitive
  uniqueness, quote constraints, snapshot retention, and API-role permissions.
  All test writes are rolled back.

Compared with SQLite, quote timestamps are typed, categories have stable IDs,
and accepted quotes require both verification timestamps. The timestamps are
not proof by themselves: a later server adapter must only set them after
validating the associated one-time verification challenges. No demo checkout,
approval, buyer invitation, or fulfillment records are imported. Do not
apply this branch to an existing customer database or upload a SQLite file.

## Verify in a fresh disposable PostgreSQL database

Connect locally as that empty database's owner with your existing PostgreSQL
connection environment. Do not run these commands against production.

```text
psql -X -v ON_ERROR_STOP=1 -f supabase/migrations/20261220092000_malabar_rfq.sql
psql -X -v ON_ERROR_STOP=1 -f database/staging/sample-catalog.sql
psql -X -v ON_ERROR_STOP=1 -f database/staging/sample-catalog.sql
psql -X -v ON_ERROR_STOP=1 -f database/staging/verify.sql
```

The migration is versioned and runs once; the seed can be repeated. Keep
connection credentials in a local secret store or host environment variables,
never in a repo, a browser bundle, or chat.

## Before a hosted pilot

1. Apply the migration to a separate empty Supabase staging project and use
   only the opt-in sample catalog. Keep the schema out of the Supabase Data
   API and disable that API if unused. The migration grants no browser or
   application access.
2. Connect the Node backend using a dedicated least-privilege runtime role.
   Port the catalog, quote submission and staff review routes to asynchronous
   PostgreSQL queries. Validate buyer/staff access, staff sessions, and
   concurrent submission handling. Leave demo payments disabled.
3. Add an approved verification provider before accepting hosted quote writes.
   Keep delivery secrets server-side and test expiry and retry behavior with
   fictional addresses and phone numbers first.
4. Test the quote path against the actual staging database, including backup
   and restore, before accepting any real buyer information. Product image
   uploads, durable staff sessions, and quote notifications are separate work.
