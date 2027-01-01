import {neighbors} from './book-index.js';
import { db, cache } from '../prisma/store.js';
import { subject } from './events.js';
import { digest, fail } from './security.js';
import { versionKey, version as catalogVersion } from './operations.js';
import { ai, restore, snapshot } from './research.js';

const day = 86400000;
const ready = { visible: true, deletedAt: null, stock: { gt: 0 } };
const fields = {
  id:true, sourceId:true, slug:true, name:true, author:true, publisher:{select:{name:true}},
  price:true, listPrice:true, coverUrl:true, categoryId:true, category:true, stock:true,
};
const building = new Map();
const keyFor = (...args) => versionKey() + ':suggest:' + digest(JSON.stringify(args));
async function cached(key) {
  if (cache?.isReady)
    try {
      return JSON.parse(await cache.get(key));
    } catch {}
}
async function put(key, value, ttl) {
  if (cache?.isReady)
    try {
      await cache.set(key, JSON.stringify(value), { EX: ttl });
    } catch {}
}
export function variantFor(experiment, person) {
  return parseInt(digest(experiment.id + ':' + person).slice(0, 8), 16) / 4294967296 <
    experiment.allocation / 100
    ? 'A'
    : 'B';
}
async function suggest(body, trained) {
  try {
    return await ai('suggest', body, 2000);
  } catch (e) {
    if (e.status !== 404) throw e;
    if (!building.has(body.id)) {
      const reload = trained
        ? restore(body.id)
        : snapshot(body.now,undefined,true).then((data) => ai('build', { ...data, id: body.id }, 6000));
      building.set(
        body.id,
        reload.finally(() => building.delete(body.id)),
      );
    }
    await building.get(body.id);
    return ai('suggest', body, 2000);
  }
}
async function trending(days, stamp) {
  const key = keyFor('trends', days, stamp);
  const hit = await cached(key);
  if (hit) return hit;
  const rows = await db.$queryRaw`
 WITH signals AS (
   SELECT "productId" id,least(count(*),5)*CASE type WHEN 'favorite' THEN 3 WHEN 'add_to_cart' THEN 4 ELSE 1 END n
   FROM "Event" WHERE at>=${new Date(Date.now() - days * day)} AND type in ('favorite','add_to_cart','view_product')
   GROUP BY 1,type,"sessionId"
   UNION ALL SELECT "productId",sum(quantity)*5 FROM "OrderItem" JOIN "Order" o ON o.id="orderId"
   WHERE o.status='completed' AND payment='paid' AND o."createdAt">=${new Date(Date.now() - days * day)} GROUP BY 1
   UNION ALL SELECT "productId",sum(stars-3) FROM "Review" WHERE visible AND "createdAt">=${new Date(Date.now() - days * day)} GROUP BY 1
 )
 SELECT id,sum(n)::int score FROM signals GROUP BY 1 HAVING sum(n)>0 ORDER BY score DESC,id LIMIT 500`;
  const ranks = rows.map((r) => ({
    ...r,
    reason: 'Được quan tâm trong ' + (days === 1 ? '24 giờ' : days + ' ngày') + ' qua',
  }));
  await put(key, ranks, 60);
  return ranks;
}
async function current(req, visitor, trained) {
  if (req.noTrack) return [];
  const from = Math.max(Date.now() - 30 * day, trained?.config.end || 0);
  const where = req.user ? { userId: req.user.id } : { anonymousId: visitor };
  const filter = {
    ...where,
    at: { gte: new Date(from) },
    type: {
      in: ['view_product', 'favorite', 'remove_favorite', 'add_to_cart', 'remove_cart', 'rate_product'],
    },
  };
  const orderBy = [{ at: 'desc' }, { id: 'desc' }];
  const latest = await db.event.findFirst({ where: filter, orderBy, select: { id: true } });
  if (!latest) return [];
  const key = keyFor('session', visitor, trained?.id, latest.id, req.user?.revision);
  const old = await cached(key);
  if (old) return old;
  const recent = await db.event.findMany({
    where: filter,
    orderBy,
    select: { at: true, productId: true, type: true, metadata: true },
    take: 80,
  });
  const values = recent.map((e) => [e.productId, e.type, +e.at, e.metadata?.stars || 1]);
  await put(key, values, 1800);
  return values;
}
export async function shelf(req, source, admin = false) {
  const person = subject(req),
    now = new Date(),
    uid = req.user?.id;
  const id = req.params?.bookId || req.query?.bookId;
  if (id && (typeof id !== 'string' || id.length > 120)) fail(400, 'Mã sách không hợp lệ.');
  const days = [1, 7, 30].includes(Number(req.query?.days)) ? Number(req.query.days) : 7;
  const [stamp, trained, experiment, orders, cart] = await Promise.all([
    catalogVersion('books'),
    db.researchRun.findFirst({ where: { kind: 'train', active: true }, select: { id: true, config: true } }),
    source === 'personalized' && !admin && !req.noTrack
      ? db.experiment.findFirst({ where: { stopped: false, start: { lte: now }, end: { gt: now } } })
      : null,
    uid
      ? db.orderItem.findMany({
          where: { order: { userId: uid } },
          select: { productId: true, order: { select: { status: true, createdAt: true } } },
        })
      : [],
    uid ? db.cartItem.findMany({ where: { userId: uid }, select: { productId: true } }) : [],
  ]);
  const variant = experiment ? variantFor(experiment, person) : null;
  const excluded = new Set(cart.map((r) => r.productId));
  const reset = [];
  for (const row of orders) {
    if (['returned', 'cancelled'].includes(row.order.status)) reset.push(row.productId);
    else excluded.add(row.productId);
  }
  if (id) excluded.add(id);
  let mode = variant === 'A' ? experiment.baseline : 'hybrid';
  if (source === 'discover') mode = 'content';
  let recent = ['personalized', 'discover', 'cart'].includes(source)
    ? await current(req, person, trained)
    : [];
  if (trained && !req.noTrack && ['personalized', 'discover', 'cart'].includes(source)) {
    const purchases = orders.filter(
      (o) => o.order.status === 'completed' && +o.order.createdAt >= trained.config.end,
    );
    recent.push(...purchases.map((o) => [o.productId, 'purchase', +o.order.createdAt, 1]));
  }
  if (source === 'cart') recent = [...recent, ...cart.map((c) => [c.productId, 'add_to_cart', +now - 1, 1])];
  let isolated = false, useIndex = false;
  if (source === 'similar' || source === 'author') {
    const book = await db.product.findFirst({ where: { id, visible: true } });
    if (!book) fail(404, 'Sách không tồn tại.');
    useIndex = source === 'similar' && book.source !== 'DEMO';
    recent = [[id, 'view_product', +now - 1, 1]];
    mode = 'content';
    isolated = true;
  }
  if (source === 'purchases' && !req.noTrack) {
    recent = orders
      .filter((o) => o.order.status === 'completed')
      .map((o) => [o.productId, 'purchase', +o.order.createdAt, 1]);
    isolated = true;
  }
  const model =
    trained?.id ||
    'live-' + digest(versionKey()).slice(0, 12) + '-' + Math.floor(+now / 3600000) + '-' + stamp;
  const key = keyFor(
    model,
    source,
    id,
    stamp,
    mode,
    days,
    uid ? req.user.revision : 0,
    person,
    req.noTrack,
    recent.map(([book, type, at, qty]) => [
      book,
      type,
      ['similar', 'author', 'cart'].includes(source) ? 0 : at,
      qty,
    ]),
    [...excluded].sort(),
  );
  const hit = !req.noTrack && (await cached(key));
  let ranking = hit?.ranking || [],
    algorithm = hit?.algorithm || source,
    degraded = false;
  if (!hit) {
    if(useIndex){
      algorithm='tfidf';
      try {
        ranking=(await neighbors({book:id})).map(m=>({...m,reason:'Nội dung tương tự cuốn sách bạn đang xem'}));
      } catch {
        degraded=true;
        algorithm='fallback';
      }
    } else if (source === 'recently-viewed') {
      if (!req.noTrack) {
        const rows = await db.event.findMany({
          where: { ...(uid ? { userId: uid } : { anonymousId: person }), type: 'view_product' },
          orderBy: { at: 'desc' },
          take: 60,
        });
        ranking = rows.map((r) => ({ id: r.productId, reason: 'Bạn đã xem gần đây' }));
      }
    } else if (source === 'author') {
      const author = (await db.product.findUnique({ where: { id } })).author;
      ranking = (
        await db.product.findMany({ where: { ...ready, author }, select: { id: true }, take: 20 })
      ).map((r) => ({ ...r, reason: 'Cùng tác giả ' + author }));
    } else if (source === 'frequently-bought-together') {
      const ids = id ? [id] : cart.map((c) => c.productId);
      if (ids.length)
        ranking = (
          await db.$queryRaw`SELECT b."productId" id,count(DISTINCT b."orderId")::int score
     FROM "OrderItem" a JOIN "OrderItem" b USING ("orderId") JOIN "Order" o ON o.id=a."orderId"
     WHERE a."productId"=ANY(${ids}::text[]) AND o.status='completed' AND payment='paid' GROUP BY 1 ORDER BY score DESC,id LIMIT 50`
        ).map((r) => ({ ...r, reason: 'Có trong ' + r.score + ' đơn hoàn thành mua cùng' }));
    } else if (source === 'purchases' && req.noTrack) {
      ranking = [];
    } else if (source === 'trending' || mode === 'popular' || (req.noTrack && !isolated)) {
      algorithm = 'popular';
      ranking = await trending(source === 'trending' ? days : 30, stamp);
    } else if (source !== 'purchases' || recent.length) {
      try {
        algorithm = mode;
        ranking = await suggest(
          {
            id: model,
            subject: person,
            mode,
            blend: trained?.config.blend,
            now: Date.now() + 1,
            recent,
            reset,
            excluded: [...excluded],
            isolated,
          },
          trained,
        );
      } catch {
        degraded = true;
        algorithm = 'fallback';
        const marker = keyFor('outage');
        if (!(await cached(marker))) {
          await db.researchRun.create({
            data: {
              kind: 'outage',
              status: 'failed',
              error: 'AI không sẵn sàng, đã chuyển sang danh sách phổ biến.',
              config: {},
            },
          });
          await put(marker, true, 120);
        }
      }
    }
    if (!degraded && !req.noTrack) await put(key, { ranking, algorithm }, 120);
  }
  const fill = ['personalized', 'discover', 'cart', 'similar'].includes(source);
  const items = [];
  // Resolve only a small page of candidates at a time and re-check live inventory on cache hits.
  async function resolve(rows) {
    const candidates = new Map();
    for (const row of rows) {
      if (!excluded.has(row.id) && !candidates.has(row.id)) candidates.set(row.id, row);
    }
    const ids = [...candidates.keys()];
    for (let page = 0; page < ids.length && items.length < 5; page += 25) {
      const batch = ids.slice(page, page + 25);
      const products = await db.product.findMany({ where: { ...ready, id: { in: batch } }, select: fields });
      const live = new Map(products.map((p) => [p.id, p]));
      for (const book of batch) {
        excluded.add(book);
        if (!live.has(book)) continue;
        const row = candidates.get(book);
        items.push({
          ...live.get(book),
          reason: row.reason,
          ...(admin ? { score: row.score, components: row.components } : {}),
        });
        if (items.length === 5) break;
      }
    }
  }
  await resolve(ranking);
  if (fill && items.length < 5) await resolve(await trending(30, stamp));
  if (fill && items.length < 5) {
    const other = await db.product.findMany({
      where: { ...ready, id: { notIn: [...excluded, ...items.map((p) => p.id)] } },
      select: fields,
      orderBy: source === 'discover' ? { name:'desc' } : { name:'asc' },
      take: 5 - items.length,
    });
    for (const p of other) items.push({ ...p, reason: 'Khám phá thêm trong kho sách' });
  }
  const version = algorithm + '-' + model;
  const batch =
    !admin && !req.noTrack && items.length
      ? await db.suggestion.create({
          data: {
            subject: person,
            source,
            items: items.map((b) => b.id),
            version,
            experimentId: degraded ? null : experiment?.id,
            variant: degraded ? null : variant,
          },
        })
      : null;
  return {
    items: items.map((item, i) => ({ ...item, position: i + 1 })),
    recommendationId: batch?.id,
    algorithm,
    version,
    cached: !!hit,
    degraded,
  };
}
export function installShelves(api) {
  for (const source of [
    'personalized',
    'similar',
    'trending',
    'frequently-bought-together',
    'recently-viewed',
    'author',
    'purchases',
    'discover',
    'cart',
  ]) {
    api.get(
      '/recommendations/' + source + (['similar', 'author'].includes(source) ? '/:bookId' : ''),
      async (req, res) => res.json(await shelf(req, source)),
    );
  }
}
