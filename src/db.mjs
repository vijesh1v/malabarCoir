import { DatabaseSync } from 'node:sqlite';
import { dirname } from 'node:path';
import { mkdirSync } from 'node:fs';
import { catalog,categories,legacyCategories } from './catalog.mjs';
export function database(path) {
  if (path !== ':memory:') mkdirSync(dirname(path), {recursive:true,mode:0o700});
  const db=new DatabaseSync(path);
  db.exec("PRAGMA foreign_keys=ON; PRAGMA busy_timeout=3000;");
  if (path !== ':memory:') db.exec('PRAGMA journal_mode=WAL;');
  db.exec(`
    CREATE TABLE IF NOT EXISTS quotes (
      id TEXT PRIMARY KEY, created_at TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'new',
      company TEXT NOT NULL, contact TEXT NOT NULL, email TEXT NOT NULL,
      product_id TEXT NOT NULL, quantity INTEGER NOT NULL CHECK(quantity > 0),
      unit TEXT NOT NULL, destination TEXT NOT NULL, message TEXT NOT NULL
    ) STRICT;

    CREATE TABLE IF NOT EXISTS catalog_admin (
      id INTEGER PRIMARY KEY CHECK(id=1), username TEXT NOT NULL, salt TEXT NOT NULL,
      digest TEXT NOT NULL, revision INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY, category TEXT NOT NULL, name TEXT NOT NULL,
      description TEXT NOT NULL, badge TEXT NOT NULL, illustration TEXT,
      photo_id TEXT UNIQUE, photo BLOB, position INTEGER NOT NULL,
      active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
      CHECK((photo_id IS NULL) = (photo IS NULL))
    ) STRICT;

    CREATE TABLE IF NOT EXISTS catalog_categories (name TEXT PRIMARY KEY COLLATE NOCASE) STRICT;
    CREATE TABLE IF NOT EXISTS category_covers (
      category TEXT PRIMARY KEY, photo_id TEXT NOT NULL UNIQUE, photo BLOB NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS demo_approvals (
      quote_id TEXT PRIMARY KEY REFERENCES quotes(id), total_cents INTEGER NOT NULL CHECK(total_cents>0),
      currency TEXT NOT NULL CHECK(currency IN ('USD','INR')), terms TEXT NOT NULL, approved_at TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS demo_invites (
      quote_id TEXT PRIMARY KEY REFERENCES quotes(id), email TEXT NOT NULL, digest TEXT NOT NULL UNIQUE,
      expires_at INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS demo_buyers (
      email TEXT PRIMARY KEY, salt TEXT NOT NULL, digest TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS demo_checkouts (
      id TEXT PRIMARY KEY, quote_id TEXT NOT NULL REFERENCES demo_approvals(quote_id),
      total_cents INTEGER NOT NULL CHECK(total_cents>0), currency TEXT NOT NULL CHECK(currency IN ('USD','INR')),
      status TEXT NOT NULL CHECK(status IN ('pending','paid','failed','cancelled')),
      created_at TEXT NOT NULL, finished_at TEXT,
      CHECK((status='pending')=(finished_at IS NULL))
    ) STRICT;
    CREATE INDEX IF NOT EXISTS demo_checkouts_quote_idx ON demo_checkouts(quote_id);
    CREATE UNIQUE INDEX IF NOT EXISTS demo_one_open_or_paid_idx ON demo_checkouts(quote_id) WHERE status IN ('pending','paid');
    CREATE TABLE IF NOT EXISTS demo_shipments (
      quote_id TEXT PRIMARY KEY REFERENCES quotes(id), payment_id TEXT NOT NULL UNIQUE REFERENCES demo_checkouts(id),
      carrier TEXT NOT NULL, tracking_reference TEXT NOT NULL, shipping_address TEXT NOT NULL,
      dispatch_date TEXT NOT NULL, updated_at TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS demo_repeat_quotes (
      quote_id TEXT PRIMARY KEY REFERENCES quotes(id),
      source_quote_id TEXT NOT NULL REFERENCES quotes(id),
      email TEXT NOT NULL, request_key TEXT NOT NULL, UNIQUE (email,request_key)
    ) STRICT;
  `);
  // Existing local databases keep their quotes; old records are not marked verified.
  db.exec('BEGIN IMMEDIATE');
  try {
    const columns=new Set(db.prepare('PRAGMA table_info(quotes)').all().map(row=>row.name));
    for (const name of ['phone','verified_at','verification_mode','product_name']) {
      if (!columns.has(name)) db.exec('ALTER TABLE quotes ADD COLUMN '+name+' TEXT');
    }
    const productColumns=new Set(db.prepare('PRAGMA table_info(products)').all().map(row=>row.name));
    if(!productColumns.has('sku')){
      db.exec('ALTER TABLE products ADD COLUMN sku TEXT');
      const move=db.prepare('UPDATE products SET category=? WHERE id=? AND category=?');
      for(const [id,old,key] of legacyCategories) move.run(categories.find(c=>c.key===key).name,id,old);
    }
    db.exec('CREATE UNIQUE INDEX IF NOT EXISTS products_sku_idx ON products(sku COLLATE NOCASE);');
    db.exec('CREATE INDEX IF NOT EXISTS quote_created_idx ON quotes(created_at DESC,id DESC);');
    const seed=db.prepare("INSERT OR IGNORE INTO products (id,category,name,description,badge,illustration,position,sku) VALUES (?,?,?,?,?,?,?,?)");
    for(const [i,p] of catalog.entries()) seed.run(p.id,p.category,p.name,p.description,p.badge,p.image,i,p.sku??null);
    db.exec('INSERT OR IGNORE INTO catalog_categories(name) SELECT category FROM products; INSERT OR IGNORE INTO catalog_categories(name) SELECT category FROM category_covers; COMMIT');
  } catch (error) {
    db.exec('ROLLBACK'); db.close(); throw error;
  }
  return db;
}
