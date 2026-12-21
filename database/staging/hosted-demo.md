# Malabar Coirs: private hosted demo

This is a separate test storefront, not the live store. A browser sign-in
gates the catalog, scripts and APIs. After signing in, use the fixed codes
`123456` (email) and `654321` (phone). These are **not** the private-site
password and never count as verified contact ownership. The app never sends
messages or accepts real orders or payments. Use only fictional details.

## Set up the database

Use only the dedicated Malabar Coirs Supabase staging database, with the Data
API off. Confirm both Phase 8 migrations and the fictional seed are already
applied before applying `20261221134000_malabar_demo_web_role.sql`. If the
Phase 8 SQL was run manually, check migration history before using a CLI push;
do not replay the DDL. The new role starts with login disabled. The old
`malabar_preview` role remains NOLOGIN. The hosted role can see active fixture
products and insert synthetic demo quotes, but cannot read, edit, or delete
quotes, or switch to the loopback preview role.

Provision a different password for the new role in interactive `psql`
(`\password malabar_demo_web`), then run
`alter role malabar_demo_web login;`. Keep secrets out of SQL worksheets,
command histories, commits, and chat messages. Use the Supabase project's
[session pooler](https://supabase.com/docs/guides/database/connecting-to-postgres)
connection details and substitute user `malabar_demo_web.<project-ref>`.
Leave port `5432`, remove query options, and URL-encode the password.

## Create a Render Free Web Service

- Select this branch, `phase9-private-hosted-demo`, not `main`.
- Runtime: Node, build: `npm ci --omit=dev`, start: `npm run start:hosted-demo`.
  Use Node `24.24.0` via `NODE_VERSION` in the Render environment. The app listens
  on Render's `PORT`; Render supplies the service's `RENDER_EXTERNAL_URL`.
- Health check: `/healthz`. It is the only public route and returns no project
  data. Do not add a custom domain for this demo.
- Set `MALABAR_DEMO_MODE=1`. Set `MALABAR_DEMO_DATABASE_URL` to the
  restricted connection URL. Certificate and hostname checks stay enabled;
  if needed set `MALABAR_DEMO_DATABASE_CA` to the relevant Supabase root PEM.
- Set `MALABAR_DEMO_ACCESS_PASSWORD` to a unique random base64url password
  of at least 32 characters. Use `demo` as the username. This password must
  differ from the database password and the fixed demonstration codes.
  Share credentials only with intended reviewers and through a safe channel.

## Smoke test before sharing

1. In a private browser window, the HTTPS root should ask for sign-in.
   A request to `/api/products` or `/api/verification/status` without
   credentials must return 401, not catalog data or codes.
2. Sign in. Choose the sample doormat and enter `buyer@example.test`,
   `+1 202 555 0123`, and fictional quote details. Get the fixed demo codes,
   verify them, submit, and confirm one quote reference appears. Have the
   database owner check that only one new quote exists and is marked
   `local-demo`. These steps don't enable hosted seller/admin pages.
3. Confirm the same challenge can't be reused and checkout is unavailable.
   To retire access, suspend the service and set
   `alter role malabar_demo_web nologin;`; rotate credentials before reuse.

Free Render services can sleep when idle. Don't use this tier or fixed codes
for live customers. Before enabling real inquiries, replace the demo workflow
with real email/phone verification and separate production access and data.
