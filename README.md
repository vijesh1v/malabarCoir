# Malabar Coirs

Local v0.4 of an English-language B2B coir storefront for U.S. wholesale buyers. The first sales workflow is **request for quote (RFQ)**, not online checkout. Catalog entries and illustrations are samples, not verified supplier listings. The prototype does not send email, collect payment, or quote freight.

## Run it

Use Node.js 24 LTS (Node.js 22.13+ also supported). No separate database server is needed. Run npm ci to install the image-processing dependency.

1. Open the project folder in Antigravity or VS Code and run **npm ci**.
2. For the phase-one local test, run **npm run start:demo**. Open http://127.0.0.1:3000 and fill in a sample email and mobile number, such as `buyer@example.com` and `+12025550123`.
3. Click **Generate demo codes**. Copy the separate email and phone codes from the server terminal into their corresponding fields, then click **Verify both codes**. The codes expire after five minutes. No email or SMS is sent. Fill out the quote details, give test consent, and submit. Save the `MC-…` reference.
4. Open http://127.0.0.1:3000/admin and sign in. Choose **Quotes**, then **View quote**. Demo requests are explicitly labeled; older requests are not marked verified and have no phone number. The existing catalog manager is under **Catalog**.
5. Run **npm test** for the automated checks. You can also inspect local data with **npm run quotes** or **npm run quotes -- MC-...**.

Use **npm start** for browsing without the OTP demo. The buyer quote form fails closed in that mode because no live delivery provider is connected. Do not expose **start:demo** to the Internet, run it behind a reverse proxy, enable it in production, or share its terminal logs. It refuses startup with a non-loopback host, a configured public origin, or `NODE_ENV=production`. To test with a separate database, set `DB_PATH` before both admin setup and app startup. For an existing database, back it up with the app stopped before upgrading.

The SQLite file is created at data/quotes.sqlite and ignored by Git. Do not upload it, environment files, supplier documents, or customer contact information. Production may set PORT, HOST, DB_PATH and PUBLIC_ORIGIN through the hosting service. The default listener accepts connections only from the same device.

## Website contact links

The hero, Contact Us section, and footer show only the business links you configure. With no settings, visitors can still open the quote form. The links open the buyer's chat, social page, or email app. They do not send a message automatically.

Set these optional variables before starting the server. PowerShell example (replace each sample with your actual **public business** details, and omit any service you don't use):

```powershell
$env:CONTACT_WHATSAPP = '15550100100'
$env:CONTACT_INSTAGRAM = 'https://www.instagram.com/your_business'
$env:CONTACT_FACEBOOK = 'https://www.facebook.com/your_business'
$env:CONTACT_EMAIL = 'sales@example.com'
npm start
```

Use the WhatsApp number with the country code and no spaces or dashes. Use direct HTTPS profile or page links for Instagram and Facebook. For hosting, set the same variables in the host's environment and restart the app. Values are public on the website when configured. No real contact details are included in the repository.

## Catalog admin (local)

1. Run **npm run admin:setup** from the same folder in an interactive terminal. Choose a username and a unique passphrase of at least 14 characters. Nothing is preconfigured. The terminal hides the password as you type; do not share it.
2. Run **npm start** if the server is not running. Open http://127.0.0.1:3000/admin and sign in.
3. Add a name, choose or enter a category, describe the product, and upload one JPEG, PNG or WebP photo (2 MB maximum). New products appear immediately on the storefront and can be selected for local test quotes. Existing items can be edited or hidden without removing old inquiries.
4. Run **npm run admin:setup** again to reset the one local admin account and invalidate its existing sessions. Run it with the same DB_PATH, if you changed that setting.

The three existing products seed automatically into the database. Existing quotes remain intact. Products, resized WebP photos and admin password hashes are saved in the ignored SQLite file, never committed to Git. Syncing the source does not sync catalog data. Back up the database before changes you need to preserve. Do not publish or share the database.

The admin uses a salted scrypt password hash, short-lived server-side sessions, an HttpOnly SameSite cookie, request-origin and CSRF checks, and login throttling. The local app binds to loopback by default. For a hosted deployment, use HTTPS and an explicit PUBLIC_ORIGIN, review access and backups, and use persistent storage; this version is not deployed. Live email and SMS delivery must be configured and checked before launch. Contact verification confirms control of those channels, not buyer identity or business legitimacy. Quote pricing and approval emails, buyer sign-in, payment, and shipping updates are intentionally not part of this release.

## Map of the code

- **public/**: storefront, styling and quote form.
- **src/catalog.mjs**: initial catalog seed. SQLite backs GET /api/products and the uploaded photos.
- **src/admin.mjs**: authenticated quote review and product management, including photo processing.
- **public/admin.html**: private catalog and quote review.
- **src/contact.mjs**: validates the configuration for the public contact links.
- **src/server.mjs**: checks verified contact proof before saving quotes. There is no public quote read API. GET /health checks the database connection.
- **src/verification.mjs**: local-only dual-code verification, expiration, attempt limits and single-use quote proof.
- **src/db.mjs**: local database schema and connection.
- **src/quotes.mjs**: operator-only quote review via host terminal.
- **test/**: integration checks; .github/workflows/ci.yml is ready to run them on GitHub.

The file-backed database is for this private pilot. The HTTP API can be kept while replacing SQLite with PostgreSQL for production. No live hosting has been configured or audited.
