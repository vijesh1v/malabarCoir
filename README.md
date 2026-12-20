# Malabar Coirs

Local v0.9 of an English-language B2B coir storefront for U.S. wholesale buyers. The first sales workflow is **request for quote (RFQ)**, not online checkout. Catalog entries and illustrations are samples, not verified supplier listings. The prototype does not send email, collect payment, or quote freight.

## Run it

Use Node.js 24 LTS (Node.js 22.13+ also supported). No separate database server is needed. Run npm ci to install the image-processing dependency.

1. Open the project folder in Antigravity or VS Code and run **npm ci**.
2. For the local test, run **npm run start:demo**. Open http://127.0.0.1:3000 and fill in a sample email and mobile number, such as `buyer@example.com` and `+12025550123`.
3. Click **Generate demo codes**. Copy the separate email and phone codes from the server terminal into their corresponding fields, then click **Verify both codes**. The codes expire after five minutes. No email or SMS is sent. Fill out the quote details, give test consent, and submit. Save the `MC-…` reference.
4. Open http://127.0.0.1:3000/admin and sign in. Choose **Quotes**, then **View quote**. Demo requests are explicitly labeled; older requests are not marked verified and have no phone number. The existing catalog manager is under **Catalog**.
5. Run **npm test** for the automated checks. You can also inspect local data with **npm run quotes** or **npm run quotes -- MC-...**.

Use **npm start** for browsing without the OTP demo. The buyer quote form fails closed in that mode because no live delivery provider is connected. Do not expose **start:demo** to the Internet, run it behind a reverse proxy, enable it in production, or share its terminal logs. It refuses startup with a non-loopback host, a configured public origin, or `NODE_ENV=production`. To test with a separate database, set `DB_PATH` before both admin setup and app startup. For an existing database, back it up with the app stopped before upgrading.

The SQLite file is created at data/quotes.sqlite and ignored by Git. Do not upload it, environment files, supplier documents, or customer contact information. Production may set PORT, HOST, DB_PATH and PUBLIC_ORIGIN through the hosting service. The default listener accepts connections only from the same device.

## Quote approval and buyer invitation (Phase 2)

1. Submit a new demo quote after verifying both codes. Sign in to **Admin → Quotes** and open its reference.
2. Enter a single approved total in USD or INR and state what it includes or excludes, especially freight, taxes, and duties. Select **Approve & prepare previews**. Older unverified quotes are not eligible. The approved price cannot be edited in this demo.
3. Review the email and SMS previews in the admin panel. No messages are sent. Select **Open buyer invitation** to try the email link. The SMS only tells the buyer to check their email.
4. Set a new buyer password. No password is issued by the seller or shared in email. The buyer sees the approved quote total and terms. On later visits to `/buyer`, sign in with the email from the quote and the password the buyer chose.
5. An unused invitation expires after 24 hours. **Prepare fresh previews** replaces the previous unused invite. Existing accounts receive a sign-in link instead of a new-password link.

This workflow is available only with `npm run start:demo`. Demo accounts and approvals are stored locally and must not be imported into a live environment. Live notifications, live checkout, and carrier integration are not enabled. The demo checkout below does not connect to a payment provider.

## My Orders and demo checkout (Phase 3)

1. Use an existing buyer account or approve a verified demo quote and follow its invitation. Returning buyers can sign in at http://127.0.0.1:3000/buyer/login.
2. **My Orders** lists quotes belonging to that buyer, including requests awaiting approval. Open **Pay now (demo)** on an approved quote. The checkout simulator reads the approved amount and currency from the server, not the browser.
3. Choose **Simulate failed payment**, **Cancel demo checkout**, or **Simulate successful payment**. Failed or cancelled checkouts can be retried from My Orders. A paid quote cannot be paid again.
4. Return to **My Orders** to see the reference and demo status. Refresh **Admin → Quotes** and open the same quote to see the matching demo status and reference.

No card details, real charges, provider credentials, or payment webhooks are involved. The simulator is limited to the loopback-only `npm run start:demo` mode. Do not publish demo data. In production, use a provider-hosted payment page and grant **Paid** only after authenticated provider confirmation of the expected amount, currency and order.

## Manual shipping and tracking (Phase 4)

1. Complete a successful **demo payment**. In **Admin → Quotes** choose **Ready to ship** and open the paid order. Unpaid or failed payments cannot enter the shipping queue.
2. Enter the full delivery address, carrier, tracking or freight reference, and dispatch date. Confirm the address and select **Mark as shipped**. Use sample addresses and references in the demo.
3. Switch the seller’s filter to **Shipped** to review the shipment or correct tracking. The signed-in buyer can refresh **My Orders** to see the dispatch date, carrier, reference, and delivery address.

This records fulfillment for the order. It does not book a carrier, buy a label, fetch live tracking events, or send a notification. Each order has one shipment record in this phase. Demo shipment records are not production data.

## Buyer workspace and repeat quotes (Phase 5)

The **Buyer sign-in** link in the storefront footer opens a separate login page. Use your existing buyer email and password. **My Orders** separates each order into Request, Seller approval, Payment and Shipping cards. Each stage says whether action is still needed.

After the account's first successful demo payment, **New quote** becomes available in My Orders. It reuses the verified email and phone from a prior paid quote. The buyer can select a product and enter a new quantity and destination without repeating OTP. The seller still reviews and approves each new quote, and payment and shipping are separate from the earlier order. First-time buyers continue using the storefront OTP flow.

## Category catalog and visual quote selection (Phase 6)

1. On the storefront, open **Products**. Choose a category tile, then browse individual products and their SKUs. **Request quote** opens the quote form with the category and product selected.
2. On the storefront or in a verified buyer's **My Orders → New quote**, choose a category and then a product card or product option. Check the selected image, SKU and description before submitting.
3. In **Admin → Catalog**, choose a category and then **Edit** beside the product. The search box finds products by name or SKU across all categories, or within the category you've opened. Replace any starter illustration with the supplier photo and confirm the supplied specs. Product IDs stay stable even if the SKU or title changes. Keep unconfirmed items hidden before going live.
4. Use **Admin → Catalog → Category** to create or rename a category, upload a cover, or restore the automatic collage of product images. Uploads accept JPEG, PNG or WebP, up to 2 MB.

Starter illustrations are explicitly labeled and are not supplier photography. Specs and availability must be checked with the supplier. The three legacy items can be hidden individually if they are not needed. No live sales, payments, notifications or shipping are enabled by this phase.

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
3. On the **Product** tab, choose an existing category from the dropdown. If needed, select **Create a category**, save its name and optional cover, and then select **Use in product form**. Add the product name, description, and one JPEG, PNG or WebP photo (2 MB maximum). New products appear on the storefront and can be quoted. Existing items can be edited or hidden without removing old inquiries.
4. On the **Category** tab, choose a category to rename it or replace its cover. Renaming keeps its products and any saved cover. A category appears on the storefront once it has at least one visible product. The **Product** and **Category** tabs preview the saved images.
5. Run **npm run admin:setup** again to reset the one local admin account and invalidate its existing sessions. Run it with the same DB_PATH, if you changed that setting.

The ten-category catalog seeds 56 new SKUs automatically. The three existing sample listings remain available, and existing edits and hidden items are preserved. Existing quotes remain intact. Products, resized WebP photos and admin password hashes are saved in the ignored SQLite file, never committed to Git. Syncing the source does not sync catalog data. There is no separate product image directory: starter illustrations are SVGs generated from the catalog in `src/catalog-art.mjs`, and uploaded photos and covers are resized to WebP and stored in SQLite. Use Admin to preview or replace them. To back them up, stop the server and copy `data/quotes.sqlite` (or your configured `DB_PATH`) to a private location. The backup contains buyer information and must not be committed or shared. Back up the database before changes you need to preserve. Do not publish or share the database.

The admin uses a salted scrypt password hash, short-lived server-side sessions, an HttpOnly SameSite cookie, request-origin and CSRF checks, and login throttling. The local app binds to loopback by default. For a hosted deployment, use HTTPS and an explicit PUBLIC_ORIGIN, review access and backups, and use persistent storage; this version is not deployed. Live email and SMS delivery must be configured and checked before launch. Contact verification confirms control of those channels, not buyer identity or business legitimacy. Seller approval and buyer sign-in are local demos. Real approval notifications, payment, and shipping updates are not part of this release.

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

## PostgreSQL quote preview (Phase 8)

The [staging guide](database/staging/README.md) shows how to run the catalog
and quote form against a dedicated PostgreSQL database. Use `npm run
start:preview` for this loopback-only test with fictional contact details.
The existing SQLite commands are unchanged. No hosted site, real contact
verification, buyer accounts or payments are enabled by this branch.
