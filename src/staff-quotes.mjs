const referencePattern = /^MC-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
export const validReference = value => typeof value === 'string' && referencePattern.test(value);

export function staffQuotes(db, { role = 'malabar_demo_staff' } = {}) {
  return {
    async verifyRole() {
      const { rows: [row] } = await db.query("select current_user as name, current_setting('row_security') as rls");
      if (row?.name !== role || row.rls !== 'on') throw new Error('Staff requires its restricted database role.');
      await db.query('select q.id, d.decision from malabar.quotes q left join malabar.staff_quote_decisions d on q.id = d.quote_id limit 0');
    },
    async list(reference = null) {
      if (reference !== null && !validReference(reference)) return [];
      const { rows } = await db.query(`
        select q.id, q.created_at, q.company, q.contact, q.email, q.phone,
          q.product_name, q.sku_snapshot, q.quantity, q.unit, q.destination, q.message,
          d.decision, d.decided_at
        from malabar.quotes q left join malabar.staff_quote_decisions d on d.quote_id = q.id
        where ($1::text is null or q.id = $1)
        order by q.created_at desc, q.id desc limit 100
      `, [reference]);
      return rows;
    },
    async decide(reference, decision) {
      if (!validReference(reference) || !['accepted','declined'].includes(decision)) return false;
      const { rowCount } = await db.query(`
        insert into malabar.staff_quote_decisions (quote_id, decision)
        select id, $2 from malabar.quotes where id = $1
        on conflict (quote_id) do nothing
      `, [reference, decision]);
      return rowCount === 1;
    }
  };
}
