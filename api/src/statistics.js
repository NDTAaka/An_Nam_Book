import { lineRevenue } from './discounts.js';
import { db, cache } from '../prisma/store.js';
import { period, settings, version } from './operations.js';
import { fail } from './security.js';

const day = 86400000;
function bucket(date, unit) {
  const local = new Date(+date + 7 * 3600000);
  if (unit === 'week') local.setUTCDate(local.getUTCDate() - ((local.getUTCDay() + 6) % 7));
  return local.toISOString().slice(0, unit === 'year' ? 4 : unit === 'month' ? 7 : 10);
}
const ratio = (n, d) => (d ? Math.round((n * 10000) / d) / 100 : null);
function increment(map, key, n = 1) {
  map.set(key, (map.get(key) || 0) + n);
}
export async function lowStock() {
  const min = (await settings()).minStock ?? 5;
  return db.$queryRaw`SELECT id,name,stock,COALESCE("minStock",${min}::integer) AS threshold FROM "Product"
    WHERE "deletedAt" IS NULL AND stock<=COALESCE("minStock",${min}::integer) ORDER BY stock,id`;
}
async function sales(range, unit, full) {
  const [orders, customers, books] = await Promise.all([
    db.order.findMany({
      where: { createdAt: range },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        code: true,
        createdAt: true,
        userId: true,
        status: true,
        payment: true,
        method: true,
        total: true,
        shippingFee: true,
        shippingDiscount: true,
        discount: true,
        user: { select: { name: true } },
        items: {
          orderBy: { productId: 'asc' },
          select: {
            lineDiscount: true,
            price: true,
            cost: true,
            quantity: true,
            productId: true,
            title: true,
            categoryName: true,
            product: { select: { category: { select: { name: true } } } },
          },
        },
      },
    }),
    db.user.count({
      where: { role: 'customer', OR: [{ createdAt: null }, { createdAt: { lt: range.lt } }] },
    }),
    db.product.findMany({
      where: {
        OR: [{ createdAt: null }, { createdAt: { lt: range.lt } }],
        AND: [{ OR: [{ deletedAt: null }, { deletedAt: { gte: range.lt } }] }],
      },
      select: { id: true, name: true },
    }),
  ]);
  const periods = new Map(),
    status = new Map(),
    methods = new Map(),
    buyers = new Map(),
    titles = new Map(),
    groups = new Map();
  let revenue = 0,
    estimated = 0,
    units = 0,
    cost = 0,
    known = true,
    completed = 0;
  for (let time = +range.gte; time < +range.lt; time += day) {
    const label = bucket(time, unit);
    periods.set(label, { label, revenue: 0, orders: 0 });
  }
  for (const o of orders) {
    const point = periods.get(bucket(o.createdAt, unit));
    point.orders++;
    increment(status, o.status);
    if (o.status !== 'completed' || o.payment !== 'paid') continue;
    completed++;
    if (o.discount > o.shippingDiscount && o.items.some((i) => i.lineDiscount == null)) estimated++;
    const amounts = lineRevenue(o);
    const net = o.total - o.shippingFee + o.shippingDiscount;
    revenue += net;
    point.revenue += net;
    increment(methods, o.method);
    const buyer = buyers.get(o.userId) || { name: o.user.name, total: 0, orders: 0 };
    buyer.total += net;
    buyer.orders++;
    buyers.set(o.userId, buyer);
    for (const [index, item] of o.items.entries()) {
      units += item.quantity;
      if (item.cost == null) known = false;
      cost += item.quantity * (item.cost || 0);
      const part = amounts[index];
      const group = item.categoryName || item.product.category.name;
      for (const [map, key, name] of [
        [titles, item.productId, item.title],
        [groups, group, group],
      ]) {
        const row = map.get(key) || { name, units: 0, revenue: 0 };
        row.units += item.quantity;
        row.revenue += part;
        map.set(key, row);
      }
    }
  }
  const clients = [...buyers.values()].sort((a, b) => b.total - a.total);
  const stats = {
    revenue,
    orders: orders.length,
    customers,
    books: books.length,
    pending: status.get('pending') || 0,
    shipping: status.get('shipping') || 0,
    cancelled: ratio(status.get('cancelled') || 0, orders.length),
    units,
    average: completed ? Math.round(revenue / completed) : null,
    returning: ratio(clients.filter((c) => c.orders > 1).length, clients.length),
    profit: known && completed ? revenue - cost : null,
  };
  if (!full) return stats;
  const sorted = (map) => [...map.values()].sort((a, b) => b.units - a.units);
  const slow = books
    .map((b) => titles.get(b.id) || { name: b.name, units: 0, revenue: 0 })
    .sort((a, b) => a.units - b.units)
    .slice(0, 10);
  return {
    stats,
    estimated,
    series: [...periods.values()],
    status: [...status],
    methods: [...methods],
    titles: sorted(titles),
    groups: sorted(groups),
    slow,
    clients: clients.slice(0, 10),
    recent: orders.slice(0, 10).map(({ items: _items, ...o }) => o),
  };
}
async function behavior({ gte, lt }) {
  // One snapshot. Keep identifiers and raw sessions in PostgreSQL.
  const [data] = await db.$queryRaw`
    WITH events AS MATERIALIZED (
      SELECT id, type, at, "userId", "sessionId" AS sid, "productId" AS book,
             "orderId", "impressionId", version, keyword, results
      FROM "Event" WHERE at >= ${gte} AND at < ${lt}
      AND ("orderId" IS NULL OR EXISTS(SELECT 1 FROM "Order" o WHERE o.id="Event"."orderId" AND o.status NOT IN ('cancelled','returned')))
    ), sessions AS (
      SELECT sid,
        min(at) FILTER (WHERE type='view_product') AS viewed,
        min(at) FILTER (WHERE type='add_to_cart') AS added,
        max(at) FILTER (WHERE type='purchase') AS bought
      FROM events GROUP BY sid
    ), carts AS (
      SELECT sid, min(at) AS added_after_view FROM events JOIN sessions USING(sid)
      WHERE type='add_to_cart' AND at > viewed GROUP BY sid
    ), checkouts AS (
      SELECT sid, min(at) AS checkout FROM events JOIN carts USING(sid)
      WHERE type='checkout' AND at > added_after_view GROUP BY sid
    ), cards AS (
      SELECT i.sid, i.book, i.version, i."userId", count(c.id) AS clicks, min(c.at) AS clicked
      FROM events i LEFT JOIN events c ON c."impressionId"=i.id AND c.type='click'
        AND c.sid=i.sid AND c.book=i.book AND c.at>=i.at
      WHERE i.type='impression' GROUP BY i.id,i.sid,i.book,i.version,i."userId"
    ), attributed AS (
      SELECT DISTINCT c.sid FROM cards c JOIN events e ON e.sid=c.sid AND e.at>c.clicked
      JOIN "OrderItem" l ON l."orderId"=e."orderId" AND l."productId"=c.book
      WHERE e.type='purchase'
    ), counters AS (
      SELECT count(*)::int AS sessions, count(viewed)::int AS viewed, count(added)::int AS carts,
        count(added_after_view)::int AS added, count(checkout)::int AS checkouts,
        count(*) FILTER (WHERE bought>checkout)::int AS purchases,
        count(bought)::int AS buyers,
        count(*) FILTER (WHERE added IS NOT NULL AND (bought IS NULL OR bought<=added))::int AS abandoned
      FROM sessions LEFT JOIN carts USING(sid) LEFT JOIN checkouts USING(sid)
    ), versions AS (
      SELECT version, count(*)::int AS impressions, sum(clicks)::int AS clicks,
        count(clicked)::int AS clicked FROM cards GROUP BY version
    ), totals AS (
      SELECT count(*)::int AS "impressionCount", coalesce(sum(clicks),0)::int AS "clickCount",
        count(clicked)::int AS clicked, count(DISTINCT "userId")::int AS people,
        count(DISTINCT sid) FILTER (WHERE clicked IS NOT NULL)::int AS "clickSessions"
      FROM cards
    ), counts AS (
      SELECT k, label, count(*)::int AS n
      FROM events e LEFT JOIN "Product" p ON p.id=e.book LEFT JOIN "Category" c ON p."categoryId"=c.id
      CROSS JOIN LATERAL (VALUES
        ('hours', extract(hour FROM e.at AT TIME ZONE 'Asia/Ho_Chi_Minh')::int || ' giờ'),
        ('views', CASE WHEN type='view_product' THEN p.name END),
        ('categories', CASE WHEN type='view_product' THEN c.name END),
        ('favorites', CASE WHEN type='favorite' THEN p.name END),
        ('adds', CASE WHEN type='add_to_cart' THEN p.name END),
        ('removes', CASE WHEN type='remove_cart' THEN p.name END),
        ('keywords', CASE WHEN type='search' THEN keyword END),
        ('empty', CASE WHEN type='search' AND results=0 THEN keyword END)
      ) AS dimensions(k,label)
      WHERE label IS NOT NULL GROUP BY k,label
    ), ranked AS (
      SELECT *, row_number() OVER (PARTITION BY k ORDER BY n DESC,label) AS position FROM counts
    )
    SELECT counters.*, totals.*,
      (SELECT count(*)::int FROM attributed) AS "aiSales",
      (SELECT count(*)::int FROM events WHERE type='visit') AS visits,
      (SELECT count(*)::int FROM events WHERE type='search_click') AS "searchClicks",
      (SELECT json_agg(versions ORDER BY impressions DESC) FROM versions) AS versions,
      (SELECT json_agg(ranked ORDER BY position) FROM ranked WHERE position<=10) AS rankings
    FROM counters CROSS JOIN totals`;
  const lists = {
    views: [],
    categories: [],
    favorites: [],
    adds: [],
    removes: [],
    hours: [],
    keywords: [],
    empty: [],
  };
  for (const { k, label, n } of data.rankings || []) lists[k].push([label, n]);
  return {
    buyingSessions: data.buyers,
    visits: data.visits,
    searchClicks: data.searchClicks,
    sessions: data.sessions,
    lists,
    funnel: [data.viewed, data.added, data.checkouts, data.purchases],
    abandonment: ratio(data.abandoned, data.carts),
    conversion: ratio(data.buyers, data.sessions),
    people: data.people,
    impressionCount: data.impressionCount,
    clickCount: data.clickCount,
    ctr: ratio(data.clicked, data.impressionCount),
    aiConversion: ratio(data.aiSales, data.clickSessions),
    versions: (data.versions || []).map((row) => ({ ...row, ctr: ratio(row.clicked, row.impressions) })),
  };
}
export async function statistics(req, res) {
  const range = period(req.query),
    span = range.lt - range.gte;
  if (span > 3660 * day) fail(400, 'Chọn tối đa 10 năm.');
  const unit = ['week', 'month', 'year'].includes(req.query.unit) ? req.query.unit : 'day';
  const revision = await version();
  const key = [
    'statistics-v3',
    new URL(process.env.DATABASE_URL).pathname,
    revision,
    req.path,
    +range.gte,
    span,
    unit,
  ].join(':');
  if (revision)
    try {
      const hit = await cache.get(key);
      if (hit) return res.json(JSON.parse(hit));
    } catch {}
  let data;
  if (req.path.toLowerCase().replace(/\/$/, '').endsWith('analytics')) data = await behavior(range);
  else {
    const [current, previous, low, activity] = await Promise.all([
      sales(range, unit, true),
      sales({ gte: new Date(+range.gte - span), lt: range.gte }, unit, false),
      lowStock(),
      db.audit.findMany({ orderBy: { at: 'desc' }, take: 10 }),
    ]);
    data = { ...current, previous, low, activity };
  }
  if (revision)
    try {
      await cache.set(key, JSON.stringify(data), { EX: 45 });
    } catch {}
  res.json(data);
}
