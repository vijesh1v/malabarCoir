# Malabar Coirs · PostgreSQL quote preview

Run a separate, loopback-only Node preview with a disposable PostgreSQL
database. It uses the existing catalog and quote form, but saves only synthetic
quotes. The SQLite demo stays available and unchanged. Nothing is deployed here.

## What is ready

- `supabase/migrations/20261220092000_malabar_rfq.sql` creates the private
  `malabar` schema with categories, products, and quote requests.
- `supabase/migrations/20261220094000_malabar_preview_role.sql` adds a
  restricted role that can read the active catalog and insert a local-demo
  quote, but cannot read, edit, or delete any quotes.
- `database/staging/sample-catalog.sql` optionally seeds two fictional
  categories and three fictional products. It does not insert quotes, staff
  accounts, buyer accounts, prices, or credentials.
- `database/staging/verify.sql` checks the sample catalog, case-insensitive
  uniqueness, quote constraints, snapshot retention, and API-role permissions.
  All test writes are rolled back.

Compared with SQLite, quote timestamps are typed, categories have stable IDs,
and accepted quotes require both verification timestamps. The timestamps are
not proof by themselves. The preview requires both local test codes, then
labels the quote `local-demo`. No email or SMS is sent. Demo quotes are not
real-contact verifications. No demo checkout,
approval, buyer invitation, or fulfillment records are imported. Do not
apply this branch to an existing customer database or upload a SQLite file.

## Verify in a fresh disposable PostgreSQL database

Connect locally as that empty database's owner with your existing PostgreSQL
connection environment. Do not run these commands against production.

```text
psql -X -v ON_ERROR_STOP=1 -f supabase/migrations/20261220092000_malabar_rfq.sql
psql -X -v ON_ERROR_STOP=1 -f supabase/migrations/20261220094000_malabar_preview_role.sql
psql -X -v ON_ERROR_STOP=1 -f database/staging/sample-catalog.sql
psql -X -v ON_ERROR_STOP=1 -f database/staging/sample-catalog.sql
psql -X -v ON_ERROR_STOP=1 -f database/staging/verify.sql
```

The migration is versioned and runs once; the seed can be repeated. Keep
connection credentials in a local secret store or host environment variables,
never in a repo, a browser bundle, or chat.

## Run the preview

1. Run the steps above against a **separate, empty staging database**. If using
   Supabase, leave the `malabar` schema out of the Data API (disable the Data API
   if unused). Do not upload the local SQLite file.
2. Provision a password for `malabar_preview` as the database owner before
   enabling login. In an interactive `psql` session, run
   `\password malabar_preview` then `alter role malabar_preview login;`.
   Keep that password out of the SQL editor, shell history, Git and chat.
   Do not use the owner, service key, or browser role in the app.
3. In your local environment, set `MALABAR_PREVIEW_DATABASE_URL` to the
   restricted login URL. Use the direct connection or
   [Supabase session pooler](https://supabase.com/docs/guides/database/connecting-to-postgres)
   address. For the session pooler, use `malabar_preview.<project-ref>` in
   place of `postgres.<project-ref>`. If needed, set `MALABAR_DB_CA_FILE` to the
   trusted root certificate path from Supabase. Use a URL without query
   parameters and URL-encode its password. TLS certificate and hostname
   verification are enforced. Only for an isolated PostgreSQL instance on
   `127.0.0.1`, you can explicitly set `MALABAR_LOCAL_DB_INSECURE=1`.
4. Run `npm ci` and `npm run start:preview` (`npm.cmd` in Windows PowerShell
   if needed). Open `http://127.0.0.1:3001`. Use `buyer@example.test` and
   `+1 202 555 0123`, choose a sample product, and enter the two codes from
   the local server terminal. On success the page displays a quote reference.
   The quote can be checked by the database owner in the staging database.
   For the old SQLite demo, keep using `npm run start:demo`.

The preview refuses production mode and non-loopback listeners. Do not put it
behind a tunnel or proxy. The test role is deliberately **not** a hosted app role.
To close this staging access, stop the preview and set
`alter role malabar_preview nologin;` as the owner.

## Before a hosted pilot

1. Verify the dedicated staging database connection with synthetic data. The
   tests use embedded PostgreSQL; they don't contact a Supabase account.
2. Implement approved email and phone verification and a separate hosted role
   that cannot insert demo quotes. Add authorized staff review and notifications.
3. Verify the private host, authorization, backup/restore and the complete
   synthetic quote path before accepting real customer data. Buyer login,
   checkout, payment, shipping and real product uploads aren't part of this preview.
