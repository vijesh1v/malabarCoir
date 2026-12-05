import { DatabaseSync } from 'node:sqlite';
import { dirname } from 'node:path';
import { mkdirSync } from 'node:fs';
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
  `);
  return db;
}
