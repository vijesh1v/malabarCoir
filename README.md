# Malabar Coirs

Private v0.1 of an English-language B2B coir storefront for U.S. wholesale buyers. The first sales workflow is **request for quote (RFQ)**, not online checkout. Catalog entries and illustrations are samples, not verified supplier listings. The prototype does not send email, collect payment, or quote freight.

## Run it

Use Node.js 24 LTS (Node.js 22.13+ also supported). No npm packages or separate database server are needed.

1. Open the extracted folder in VS Code.
2. In its terminal, run **npm start**.
3. Open http://127.0.0.1:3000, choose a product and enter sample details.
4. Run **npm run quotes** in a second terminal. To inspect one test quote, run **npm run quotes -- MC-...** with its exact reference. Quote details are shown only in the local terminal, not a public endpoint.
5. Run **npm test** for the automated checks. The tests use temporary data.

The SQLite file is created at data/quotes.sqlite and ignored by Git. Do not upload it, environment files, supplier documents, or customer contact information. Production may set PORT, HOST, DB_PATH and PUBLIC_ORIGIN through the hosting service. The default listener accepts connections only from the same device.

## Map of the code

- **public/**: storefront, styling and quote form.
- **src/catalog.mjs**: sample product catalog served by GET /api/products.
- **src/server.mjs**: validates and saves POST /api/quotes; quotes are not readable over HTTP. GET /health checks the database connection.
- **src/db.mjs**: local database schema and connection.
- **src/quotes.mjs**: operator-only quote review via host terminal.
- **test/**: integration checks; .github/workflows/ci.yml is ready to run them on GitHub.

The file-backed database is for this private pilot. The HTTP API can be kept while replacing SQLite with PostgreSQL for production. No live hosting has been configured or audited.
