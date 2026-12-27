import { db } from '../prisma/store.js';
import { neighbors } from './book-index.js';
import { amount, paging } from './operations.js';

export const publicFields = {
  id: true,
  name: true,
  author: true,
  description: true,
  price: true,
  listPrice: true,
  stock: true,
  isbn: true,
  slug: true,
  coverUrl: true,
  gallery: true,
  categoryId: true,
  category: true,
  visible: true,
  featured: true,
  isNew: true,
  releasedAt: true,
  createdAt: true,
  details: true,
};

export async function catalogPage(q) {
  const { take, skip } = paging({ ...q, size: q.size || 20 });
  const query = String(q.q || '')
      .trim()
      .slice(0, 180),
    categoryId = String(q.category || '');
  const lower = amount(Number(q.min || 0), 'giá từ'),
    upper = amount(Number(q.max || 100000000), 'giá đến');
  const recent = q.recent === '1',
    featured = q.featured === '1',
    sort = String(q.sort || '');
  const related =
    query.length >= 3
      ? (await neighbors({ query }).catch(() => [])).filter((m) => m.score >= 0.12).map((m) => m.id)
      : [];
  // Keep literal name matches ahead of semantic matches. Rank before taking a page.
  const ids = await db.$queryRaw`
    SELECT p.id, count(*) OVER()::int AS total
    FROM "Product" p JOIN "Category" c ON c.id=p."categoryId"
    CROSS JOIN (SELECT lower(unaccent(${query}::text)) AS term) q
    WHERE p.visible AND p.publication='PUBLISHED' AND p."deletedAt" IS NULL
      AND (${categoryId}::text = '' OR p."categoryId" = ${categoryId})
      AND p.price BETWEEN ${lower} AND ${upper}
      AND (NOT ${featured} OR p.featured)
      AND (NOT ${recent} OR p."isNew" OR p."releasedAt"<=(now() at time zone 'Asia/Ho_Chi_Minh')::date)
      AND (term='' OR strpos(lower(unaccent(p.name)),term)>0 OR strpos(lower(unaccent(p.author)),term)>0
        OR strpos(lower(unaccent(c.name)),term)>0 OR p.isbn=term OR p.id=term
        OR p.id=ANY(${related}::text[]))
    ORDER BY CASE WHEN ${sort}='asc' THEN p.price END,
      CASE WHEN ${sort}='desc' THEN p.price END DESC,
      CASE WHEN ${recent} THEN p."isNew" END DESC,
      CASE WHEN ${recent} OR ${sort}='new' THEN p."releasedAt" END DESC NULLS LAST,
      (strpos(lower(unaccent(p.name)),term)=1) DESC,
      (strpos(lower(unaccent(p.name)),term)>0) DESC,
      array_position(${related}::text[],p.id) NULLS LAST, p.id
    LIMIT ${take} OFFSET ${skip}`;
  if (!ids.length && skip) return catalogPage({ ...q, page: 1 });
  const rows = await db.product.findMany({
    where: { visible: true, id: { in: ids.map((r) => r.id) } },
    select: publicFields,
  });
  const byId = new Map(rows.map((row) => [row.id, row]));
  return {
    rows: ids.map((row) => byId.get(row.id)).filter(Boolean),
    total: ids[0]?.total || 0,
    page: 1 + skip / take,
    size: take,
  };
}
export async function findBooks(query, category, limit = 20) {
  return (await catalogPage({ q: query, category, size: limit })).rows;
}

export async function discovery() {
  const [categories, views] = await Promise.all([
    db.category.findMany({
      where: { visible: true, products: { some: { visible: true } } },
      orderBy: [{ position: 'asc' }, { name: 'asc' }],
    }),
    db.event.groupBy({
      by: ['productId'],
      where: { type: 'view_product', product: { visible: true } },
      _count: { productId: true },
      orderBy: [{ _count: { productId: 'desc' } }, { productId: 'asc' }],
      take: 6,
    }),
  ]);
  const rows = await db.product.findMany({
    where: { visible: true, id: { in: views.map((row) => row.productId) } },
    include: { category: true },
  });
  return {
    categories,
    books: views.map((row) => rows.find((book) => book.id === row.productId)).filter(Boolean),
  };
}
