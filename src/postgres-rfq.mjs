import { randomUUID } from 'node:crypto';

export function postgresRfq(db, { role = 'malabar_preview', fixtureOnly = false } = {}) {
  return {
    async verifyRole() {
      const { rows: [row] } = await db.query(
        "select current_user as name, current_setting('row_security') as rls"
      );
      if (row?.name !== role || row.rls !== 'on')
        throw new Error('The preview requires its restricted database role.');
      await db.query('select id from malabar.products limit 0');
    },
    async catalog() {
      const { rows } = await db.query(`
        select p.id, p.sku, p.name, p.description, p.badge, p.illustration,
               c.id as category_id, c.name as category
        from malabar.products p join malabar.catalog_categories c on c.id = p.category_id
        where p.active and (not $1::boolean or left(p.id, 7) = 'sample-')
        order by lower(c.name), c.id, p.position, p.id
      `, [fixtureOnly]);
      const categories = new Map();
      const products = rows.map(row => {
        const { category_id, illustration, ...product } = row;
        if (!categories.has(category_id))
          categories.set(category_id, { id: category_id, name: product.category, count: 0 });
        categories.get(category_id).count++;
        if (/^[a-z0-9-]{1,55}$/.test(illustration ?? ''))
          product.sampleUrl = '/media/sample-catalog/' + illustration + '.svg';
        return product;
      });
      return { products, categories: [...categories.values()] };
    },
    async submit(q, verifiedAt) {
      const reference = 'MC-' + randomUUID();
      // Snapshot only the active catalog row at the time of insert. No read back
      // of quote rows and no acceptance of product name/SKU supplied by callers.
      const { rowCount } = await db.query(`
        insert into malabar.quotes (
          id, company, contact, email, phone, product_id, product_name, sku_snapshot,
          quantity, unit, destination, message, email_verified_at, phone_verified_at,
          consented_at, verification_mode
        )
        select $1, $2, $3, $4, $5, p.id, p.name, p.sku, $7, $8, $9, $10,
          $11::timestamptz, $11::timestamptz, transaction_timestamp(), 'local-demo'
        from malabar.products p where p.id = $6 and p.active
          and (not $12::boolean or left(p.id, 7) = 'sample-')
      `, [reference, q.company, q.contact, q.email, q.phone, q.productId, q.quantity,
        q.unit, q.destination, q.message, verifiedAt, fixtureOnly]);
      return rowCount === 1 ? reference : null;
    }
  };
}
