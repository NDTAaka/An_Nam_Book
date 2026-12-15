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
function ranked(counts) {
  return [...counts].sort((a, b) => b[1] - a[1]).slice(0, 10);
}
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
          select: {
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
    const subtotal = o.items.reduce((sum, i) => sum + i.quantity * i.price, 0);
    const net = o.total - o.shippingFee + o.shippingDiscount;
    revenue += net;
    point.revenue += net;
    increment(methods, o.method);
    const buyer = buyers.get(o.userId) || { name: o.user.name, total: 0, orders: 0 };
    buyer.total += net;
    buyer.orders++;
    buyers.set(o.userId, buyer);
    let allocated = 0,
      running = 0;
    for (const item of o.items) {
      units += item.quantity;
      if (item.cost == null) known = false;
      cost += item.quantity * (item.cost || 0);
      running += item.price * item.quantity;
      const part = subtotal ? Math.round((net * running) / subtotal) - allocated : 0;
      allocated += part;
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
async function behavior(at) {
  const events = await db.event.findMany({
    where: { at },
    orderBy: { at: 'asc' },
    select: {
      type: true,
      sessionId: true,
      userId: true,
      at: true,
      keyword: true,
      results: true,
      impressionId: true,
      id: true,
      productId: true,
      product: { select: { name: true, category: { select: { name: true } } } },
      order: { select: { items: { select: { productId: true } } } },
    },
  });
  const sessions = new Map(),
    impressions = new Set(),
    clicks = new Set(),
    people = new Set();
  const maps = {
    views: new Map(),
    favorites: new Map(),
    adds: new Map(),
    categories: new Map(),
    keywords: new Map(),
    empty: new Map(),
    hours: new Map(),
  };
  let visits = 0,
    searchClicks = 0,
    clickCount = 0,
    impressionCount = 0;
  for (const e of events) {
    const s = sessions.get(e.sessionId) || { stage: 0, clicked: new Set() };
    sessions.set(e.sessionId, s);
    increment(maps.hours, ((e.at.getUTCHours() + 7) % 24) + ' giờ');
    if (e.type === 'visit') visits++;
    if (e.type === 'search_click') searchClicks++;
    if (e.type === 'search' && e.keyword) {
      increment(maps.keywords, e.keyword);
      if (!e.results) increment(maps.empty, e.keyword);
    }
    if (e.type === 'view_product') {
      increment(maps.views, e.product.name);
      increment(maps.categories, e.product.category.name);
      s.stage = Math.max(s.stage, 1);
    }
    if (e.type === 'favorite') increment(maps.favorites, e.product.name);
    if (e.type === 'add_to_cart') {
      increment(maps.adds, e.product.name);
      s.cart = true;
      if (s.stage === 1) s.stage = 2;
    }
    if (e.type === 'checkout' && s.stage === 2) s.stage = 3;
    if (e.type === 'purchase') {
      if (s.stage === 3) s.stage = 4;
      if (s.cart) s.converted = true;
      s.paid = true;
      if (e.order.items.some((i) => s.clicked.has(i.productId))) s.aiSale = true;
    }
    if (e.type === 'impression') {
      impressionCount++;
      impressions.add(e.id);
      if (e.userId) people.add(e.userId);
    }
    if (e.type === 'click' && impressions.has(e.impressionId)) {
      clicks.add(e.impressionId);
      clickCount++;
      s.clicked.add(e.productId);
    }
  }
  const count = (fn) => [...sessions.values()].filter(fn).length;
  return {
    visits,
    searchClicks,
    sessions: sessions.size,
    funnel: [1, 2, 3, 4].map((step) => count((s) => s.stage >= step)),
    abandonment: ratio(
      count((s) => s.cart && !s.converted),
      count((s) => s.cart),
    ),
    conversion: ratio(
      count((s) => s.paid),
      sessions.size,
    ),
    people: people.size,
    impressionCount,
    clickCount,
    ctr: ratio(clicks.size, impressionCount),
    aiConversion: ratio(
      count((s) => s.aiSale),
      count((s) => s.clicked.size),
    ),
    lists: Object.fromEntries(Object.entries(maps).map(([k, v]) => [k, ranked(v)])),
  };
}
export async function statistics(req, res) {
  const range = period(req.query),
    span = range.lt - range.gte;
  if (span > 3660 * day) fail(400, 'Chọn tối đa 10 năm.');
  const unit = ['week', 'month', 'year'].includes(req.query.unit) ? req.query.unit : 'day';
  const revision = await version();
  const key = [
    'statistics',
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
