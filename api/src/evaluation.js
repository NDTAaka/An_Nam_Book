import { db } from '../prisma/store.js';
import { period } from './operations.js';
import { fail } from './security.js';
import { model } from './recommend.js';

const day = 86400000;
const limit = 250;

// Only interactions before the first day can enter profiles or co-purchase counts.
// The test labels are distinct books in completed orders placed in the selected period.
export async function evaluate(req, res) {
  const { gte, lt } = period(req.query);
  if (lt - gte > 366 * day) fail(400, 'Chọn tối đa 366 ngày để đánh giá.');
  const start = new Date(+gte - 90 * day);
  const recent = new Date(+gte - 30 * day);
  const [products, targets, purchases, popularity] = await db.$transaction(
    [
      db.$queryRaw`
      SELECT p.id, p.author, p.description, c.name AS category
      FROM "Product" p JOIN "Category" c ON c.id=p."categoryId"
      WHERE p.visible AND (p.source<>'DEMO' OR NOT EXISTS (SELECT 1 FROM "Product" WHERE source<>'DEMO')) AND p."deletedAt" IS NULL AND
        (p."createdAt" IS NULL OR p."createdAt"<${gte} OR EXISTS (
          SELECT 1 FROM "Event" e WHERE e."productId"=p.id AND e.at<${gte}
        ))
      ORDER BY p.id`,
      db.$queryRaw`
      SELECT o."userId", array_agg(DISTINCT i."productId") AS books
      FROM "Order" o JOIN "OrderItem" i ON i."orderId"=o.id JOIN "User" u ON u.id=o."userId"
      WHERE o."createdAt">=${gte} AND o."createdAt"<${lt} AND o.status='completed'
        AND o.payment='paid' AND u.role='customer'
        AND (NOT EXISTS (SELECT 1 FROM "Product" WHERE source<>'DEMO') OR EXISTS (SELECT 1 FROM "Product" p WHERE p.id=i."productId" AND p.source<>'DEMO'))
      GROUP BY o."userId" ORDER BY md5(o."userId") LIMIT ${limit + 1}`,
      db.$queryRaw`
      SELECT o."userId", array_agg(i."productId") AS books
      FROM "Order" o JOIN "OrderItem" i ON i."orderId"=o.id
      WHERE o."createdAt">=${start} AND o."createdAt"<${gte} AND (
        EXISTS (SELECT 1 FROM "History" h WHERE h."orderId"=o.id AND h.status='completed' AND h.at<${gte})
        OR (o.status='completed' AND NOT EXISTS (SELECT 1 FROM "History" h WHERE h."orderId"=o.id))
      ) AND NOT EXISTS (SELECT 1 FROM "History" h WHERE h."orderId"=o.id AND h.status='returned' AND h.at<${gte})
      GROUP BY o."userId"`,
      db.$queryRaw`
      SELECT i."productId" AS id, count(DISTINCT e."sessionId")::int AS n
      FROM "Event" e JOIN "OrderItem" i ON i."orderId"=e."orderId"
      WHERE e.type='purchase' AND e.at>=${recent} AND e.at<${gte}
        AND NOT EXISTS (SELECT 1 FROM "History" h WHERE h."orderId"=e."orderId"
          AND h.status IN ('cancelled','returned') AND h.at<${gte})
      GROUP BY i."productId"`,
    ],
    { isolationLevel: 'RepeatableRead' },
  );
  const cohort = targets.slice(0, limit);
  const info = { sampled: targets.length > limit, considered: cohort.length, products: products.length };
  if (!cohort.length || products.length < 2) return res.json({ ...info, users: 0, rows: [] });
  const histories = new Map(
    purchases.map(({ userId, books }) => [userId, books.map((id) => ({ id, type: 'purchase' }))]),
  );
  const events = await db.event.findMany({
    where: {
      userId: { in: cohort.map((t) => t.userId) },
      at: { gte: start, lt: gte },
      type: { in: ['view_product', 'add_to_cart'] },
      productId: { not: null },
    },
    select: { userId: true, productId: true, type: true },
  });
  for (const e of events) {
    if (!histories.has(e.userId)) histories.set(e.userId, []);
    histories.get(e.userId).push({ id: e.productId, type: e.type });
  }
  const catalog = new Set(products.map((p) => p.id));
  const profiles = cohort.map((t) => ({
    history: (histories.get(t.userId) || []).filter((h) => catalog.has(h.id)),
    targets: t.books,
  }));
  const response = await fetch(new URL('/internal/evaluate', process.env.AI_URL || 'http://127.0.0.1:8000'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(15000),
    body: JSON.stringify({
      products,
      profiles,
      baskets: purchases.map((p) => p.books.filter((id) => catalog.has(id))),
      popularity: Object.fromEntries(popularity.filter(p=>catalog.has(p.id)).map((p) => [p.id, p.n])),
    }),
  }).catch(() => null);
  if (!response?.ok) fail(503, 'Chưa thể đánh giá. Hãy kiểm tra dịch vụ AI rồi thử lại.');
  const result = await response.json();
  if (result.version !== model.version) fail(503, 'Phiên bản AI và API chưa đồng bộ.');
  res.json({ ...info, ...result });
}
