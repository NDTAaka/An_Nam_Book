import {version as revision} from './operations.js';
import { selectBooks } from './selection.js';
import { readFileSync } from 'node:fs';
import { db, cache } from '../prisma/store.js';
export const model = JSON.parse(readFileSync(new URL('../../ai/model.json', import.meta.url), 'utf8'));
export function cacheKey(user) {
  return ['books', new URL(process.env.DATABASE_URL).pathname, model.version, user ? user.id + ':' + user.revision : 'guest']
    .join(':');
}
async function cacheDeadline(operation) {
  let timer;
  try {
    return await Promise.race([operation, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('Redis timeout')), 250);
    })]);
  } finally { clearTimeout(timer); }
}
export async function recommendations(user) {
  const stamp = new Date(),
    valid = { visible: true, stock: { gt: 0 } };
  const purchased = user ? await db.orderItem.findMany({ where: { order: { userId: user.id,status:{notIn:['cancelled','returned']} } }, select: { productId: true },
    distinct: ['productId'] }) : [];
  const excluded = new Set(purchased.map(i => i.productId));
  const key = cacheKey(user);
  const catalogRevision=await revision('books');
  if (cache?.isReady) {
    let hit;
    try { hit = JSON.parse(await cacheDeadline(cache.get(key))); } catch {}
    if (hit?.ranks?.length && catalogRevision!==null && hit.catalogRevision===catalogRevision) {
      const live = await db.product.findMany({
        where: { ...valid, id: { in: hit.ranks.map(r => r.id) } },
        include: { category: true },
      });
      const items = selectBooks(hit.ranks, [], live, excluded);
      if (items.length === hit.ranks.length) return { items, version: hit.version, cached: true };
    }
  }
  const products = await db.product.findMany({ where:{visible:true},include: { category: true }, orderBy: { id: 'asc' } });
  const candidates = products.filter(p => p.visible && p.stock > 0 && !excluded.has(p.id)).map(p => p.id);
  const counts = await db
    .$queryRaw`SELECT i."productId" AS id, count(DISTINCT e."sessionId")::int AS n FROM "Event" e JOIN "OrderItem" i ON i."orderId"=e."orderId" JOIN "Order" o ON o.id=e."orderId" WHERE o.status NOT IN ('cancelled','returned') AND e.type='purchase' AND e.at>=${new Date(+stamp-30*86400000)} AND e.at<${stamp} GROUP BY i."productId"`;
  const byId = new Map(counts.map(x => [x.id, x.n]));
  const popular = candidates.slice().sort((a, b) => (byId.get(b) || 0) - (byId.get(a) || 0) || a.localeCompare(b)).map(id =>
({ id, reason: (byId.get(id) || 0) + ' phiên mua trong 30 ngày' }));
  let version = 'popular-v1',
    ranks = [],
    degraded = false;
  if (user) {
    const events = await db.event.findMany({ where: { userId: user.id, type: { in: ['view_product', 'add_to_cart',
          'purchase'] }, at: { lt: stamp } }, include: { order: { include: { items: true } } } });
    const history = events.filter(e=>!['cancelled','returned'].includes(e.order?.status)).flatMap(e => (e.order ? e.order.items.map(i => i.productId) : [e.productId]).map(id => ({ id, type: e
        .type })));
    if (history.length && candidates.length) {
      try {
        const related=await db.$queryRaw`WITH peers AS (
          SELECT DISTINCT o."userId" FROM "Order" o JOIN "OrderItem" i ON o.id=i."orderId"
          WHERE o.status='completed' AND o."userId"<>${user.id} AND i."productId"=ANY(${history.map(h=>h.id)}::text[])
        ) SELECT i."productId" AS id,count(DISTINCT o."userId")::int AS n
          FROM peers JOIN "Order" o USING ("userId") JOIN "OrderItem" i ON i."orderId"=o.id
          WHERE o.status='completed' GROUP BY i."productId"`;
        const response = await fetch(new URL('/internal/rank', process.env.AI_URL || 'http://127.0.0.1:8000'), { method: 'POST',
          headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ products: products.map(p => ({ id: p.id,
              category: p.category.name, author: p.author, description: p.description })), history, candidates, related:Object.fromEntries(related.map(r=>[r.id,r.n])) }),
          signal: AbortSignal.timeout(1800) });
        if (!response.ok) throw Error();
        const data = await response.json();
        if (data.version !== model.version || !Array.isArray(data.ranks)) throw Error();
        ranks = data.ranks.filter(r => typeof r?.id === 'string' && typeof r.reason === 'string');
        if (ranks.length) version = data.version;
      } catch { degraded = true; }
    }
  }
  const items = selectBooks(ranks, popular, products, excluded);
  if (cache?.isReady && !degraded) {
    try { await cacheDeadline(cache.set(key, JSON.stringify({ version, catalogRevision, ranks: items.map(({ id, reason, score }) => ({ id, score,
            reason })) }), { EX: 600 })); } catch {}
  }
  return { items, version, cached: false };
}
