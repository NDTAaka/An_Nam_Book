import { db } from '../prisma/store.js';

// Use the same matching and ordering for typeahead and the catalog.
export async function findBooks(query, categoryId, limit = null) {
  const ids = await db.$queryRaw`
    SELECT p.id FROM "Product" p JOIN "Category" c ON c.id = p."categoryId"
    CROSS JOIN (SELECT lower(unaccent(${query}::text)) AS term) q
    WHERE p.visible AND (${categoryId}::text = '' OR p."categoryId" = ${categoryId})
      AND (strpos(lower(unaccent(p.name)), term) > 0 OR strpos(lower(unaccent(p.author)), term) > 0
        OR strpos(lower(unaccent(c.name)), term) > 0)
    ORDER BY (strpos(lower(unaccent(p.name)), term) = 1) DESC, p.id
    LIMIT ${limit}::int`;
  const rows = await db.product.findMany({ where: { visible: true, id: { in: ids.map(r => r.id) } }, include: { category: true } });
  const byId = new Map(rows.map(row => [row.id, row]));
  return ids.map(row => byId.get(row.id)).filter(Boolean);
}

export async function discovery() {
  const [categories, views] = await Promise.all([
    db.category.findMany({ where: { visible:true, products: { some: { visible: true } } }, orderBy: [{position:'asc'},{name:'asc'}] }),
    db.event.groupBy({ by: ['productId'], where: { type: 'view_product', product: { visible: true } },
      _count: { productId: true }, orderBy: [{ _count: { productId: 'desc' } }, { productId: 'asc' }], take: 6 }),
  ]);
  const rows = await db.product.findMany({ where: { visible: true, id: { in: views.map(row => row.productId) } }, include: { category: true } });
  return { categories, books: views.map(row => rows.find(book => book.id === row.productId)).filter(Boolean) };
}
