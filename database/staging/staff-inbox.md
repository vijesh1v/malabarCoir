# Malabar Coirs: private staff quote inbox

This extension is for the existing **private demo** only. Staff use an independent
sign-in at /staff with username **staff**, not the storefront's Basic Auth.
They can list the latest 100 fictional requests or find a complete MC reference
and Accept or Decline it exactly once. Accept is acceptance for staff processing,
not price approval or buyer acceptance. No orders, money, SMS or email. Never enter
real contact or customer data. Staff sessions last one hour and disappear on
restart; decisions persist in PostgreSQL.

## Prepare the database before switching Render branches

1. Confirm you are in the dedicated Malabar Coirs Staging Supabase project, not
   another database. In SQL Editor apply only
   supabase/migrations/20261222134500_malabar_staff_inbox.sql, once. Earlier
   versions already applied manually must not be replayed.
2. In an authenticated owner psql session, set a fresh random database password
   with \password malabar_demo_staff, and then execute
   ALTER ROLE malabar_demo_staff LOGIN;
   Save the password privately. Do not paste it into SQL Editor, chat or Git.
   The role cannot read non-demo quotes, update or delete quotes or decisions,
   or assume the buyer role; new decisions are stored separately.
3. Use the existing Supabase session pooler hostname from the dashboard,
   port 5432, user malabar_demo_staff.<project-ref>, database postgres,
   and the same trusted certificate used with the buyer role. Test TLS
   verify-full, current_user, row_security and reads before proceeding.
   Build the URI without query options and with the new password URL-encoded.

## Render environment

Keep all existing buyer demo configuration unchanged. Add:
- MALABAR_STAFF_ACCESS_PASSWORD: independently generated random
  base64url password, 32–128 characters, different from all existing secrets.
- MALABAR_STAFF_DATABASE_URL: separately authenticated staff session pooler URI.
- MALABAR_STAFF_MODE: 1, only once all setup is ready.

Choose the phase10-private-staff-inbox branch; keep the same start command
npm run start:hosted-demo and health endpoint /healthz. Keep existing TLS CA,
Node version, buyer credentials and other environment settings. Do not enable
staff mode on an unprepared branch. If startup fails, disable MALABAR_STAFF_MODE
or return to the previous branch while investigating. Authentication errors
are reported without passwords or raw connection details.

## Verify the demo

- Without credentials, / returns 401; /staff shows only the staff sign-in page,
  never quote data. The buyer password must not work for the staff login.
- Using the storefront test contact buyer@example.test and +1 202 555 0123,
  submit a fictional quote with the fixed demo codes and note its MC reference.
- After staff sign-in, search for that reference, Accept it, confirm the
  persisted accepted-for-processing label. Create a second fictional quote,
  Decline it, verify both after logout and login. There is no undo or price entry.
- Log out; confirm no quote details remain available. Confirm staff credentials
  do not grant storefront access and unauthenticated /healthz still returns 200.

Staff access is optional while provisioning. Disabling it does not remove saved
decisions. Do not enable this demo for actual business transactions.