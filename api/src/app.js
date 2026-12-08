import express from 'express';
import { randomUUID } from 'node:crypto';
import { db } from '../prisma/store.js';
import { fail, string, number, publicUser } from './security.js';
import { record, touch } from './events.js';
import { changeCart, checkout, getCart, transition, withLines } from './commerce.js';
import { recommendations } from './recommend.js';
import { dateRange, summarize } from './metrics.js';

import { installAuth, sessionUser } from './auth.js';
import { findBooks, discovery } from './search.js';
import { installAccount } from './addresses.js';

export const app = express();
const api = express.Router();
if (process.env.TRUST_PROXY === '1') app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use('/api', api);
api.use(express.json({ limit: '32kb' }));
api.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && (req.headers['sec-fetch-site'] === 'cross-site' || req.get('X-An-Nam-Request') !== '1')) return res.status(
    403).json({ error: 'Nguồn yêu cầu không hợp lệ.' });
  req.body ??= {};
  next();
});
api.get('/health', (_req, res) => res.json({ status: 'ok' }));
api.get('/ready', async (_req, res) => {
  await db.$queryRaw`SELECT 1 FROM "Product" LIMIT 1`;
  res.json({ status: 'ok' });
});
const options = { httpOnly: true, sameSite: 'lax', path: '/', secure: process.env.COOKIE_SECURE === 'true' };
api.use(async (req, res, next) => {
  const cookies = Object.fromEntries((req.headers.cookie || '').split(';').map(part => part.trim().split('=')));
  req.visitor = cookies.visitor;
  if (!/^[0-9a-f-]{36}$/.test(req.visitor || '')) {
    req.visitor = randomUUID();
    res.cookie('visitor', req.visitor, { ...options, secure: options.secure || req.secure, maxAge: 30 * 86400000 });
  }
  req.token = cookies.session;
  if (req.token) req.user = await sessionUser(req.token);
  if (req.method === 'GET') await db.$transaction(tx => touch(tx, req.visitor));
  next();
});

function customer(req, _res, next) { if (!req.user) fail(401, 'Vui lòng đăng nhập.');
  next(); }

function admin(req, _res, next) { if (req.user.role !== 'admin') fail(403, 'Chỉ dành cho quản trị viên.');
  next(); }
api.get('/session', async (req, res) => {
  res.json({ user: req.user ? publicUser(req.user) : null });
});
installAuth(api);
installAccount(api, customer);
api.get('/categories', async (_req, res) => res.json(await db.category.findMany({ orderBy: { name: 'asc' } })));
api.get('/products', async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 180),
    categoryId = String(req.query.category || '');
  if (q) return res.json(await findBooks(q, categoryId));
  res.json(await db.product.findMany({ where: { visible: true, ...(categoryId ? { categoryId } : {}) },
    include: { category: true }, orderBy: { id: 'asc' } }));
});
api.get('/search', async (req, res) => {
  const term = String(req.query.q || '').trim().slice(0, 180);
  res.json(term ? { categories: [], books: await findBooks(term, '', 6) } : await discovery());
});
api.get('/products/:id', async (req, res) => {
  const product = await db.product.findFirst({ where: { id: req.params.id, visible: true }, include: { category: true } });
  if (!product) fail(404, 'Không tìm thấy sách.');
  res.json(product);
});
api.get('/recommendations', async (req, res) => res.json(await recommendations(req.user)));
api.get('/bestsellers', async (req, res) => {
  const period = req.query.period || 'all';
  if (!['all','month'].includes(period)) fail(400, 'Kỳ xếp hạng không hợp lệ.');
  const today = new Date(Date.now() + 7 * 3600000).toISOString().slice(0,10);
  const order = { status: 'completed' };
  if (period === 'month') order.createdAt = dateRange(today.slice(0,7) + '-01', today);
  const sales = await db.orderItem.groupBy({
    by: ['productId'], where: { order, product: { visible: true } }, _sum: { quantity: true },
    orderBy: [{ _sum: { quantity: 'desc' } }, { productId: 'asc' }],
  });
  const products = await db.product.findMany({
    where: { visible: true, id: { in: sales.map(row => row.productId) } }, include: { category: true },
  });
  const books = new Map(products.map(book => [book.id, book]));
  res.json(sales.filter(row => books.has(row.productId)).map(row => ({ ...books.get(row.productId), sold: row._sum.quantity })));
});
api.post('/events', async (req, res) => {
  const { type } = req.body;
  if (!['view_product', 'impression', 'click', 'search_click'].includes(type)) fail(400, 'Loại sự kiện không hợp lệ.');
  const data = { type, id: string(req.body.eventId, 'mã sự kiện'), productId: string(req.body.productId, 'mã sách') };
  if (type === 'impression') Object.assign(data, { position: number(req.body.position, 1, 5, 'vị trí'), version: string(req
      .body.version, 'phiên bản') });
  if (type === 'click') data.impressionId = string(req.body.impressionId, 'mã lượt hiển thị');
  const created = await db.$transaction(async tx => {
    if (!await tx.product.findFirst({ where: { id: data.productId, visible: true } })) fail(404,
      'Không tìm thấy sách.');
    return record(tx, req, data);
  });
  res.json({ created });
});
api.get('/cart', customer, async (req, res) => res.json(await getCart(req.user.id)));
for (const [method, mode] of [
    ['post', 'add'],
    ['put', 'set'],
    ['delete', 'delete']
  ]) {
  api[method]('/cart/:id', customer, async (req, res) => res.json(await changeCart(req, mode)));
}
api.post('/orders', customer, async (req, res) => res.json(await checkout(req)));
api.get('/orders/request/:requestId', customer, async (req, res) => {
  const order = await db.order.findUnique({ where: { userId_requestId: { userId: req.user.id, requestId: req.params.requestId } } });
  res.json({ order });
});
api.get('/orders', customer, async (req, res) => res.json(await db.order.findMany({ where: { userId: req.user.id },
  orderBy: { createdAt: 'desc' } })));
api.get('/orders/:id', customer, async (req, res) => {
  const order = await db.order.findFirst({ where: { id: req.params.id, userId: req.user.id }, include: withLines });
  if (!order) fail(404, 'Không tìm thấy đơn.');
  res.json(order);
});
api.post('/orders/:id/cancel', customer, async (req, res) => res.json(await transition(req, 'cancelled')));
api.use('/admin', customer, admin);
api.get('/admin/overview', async (_req, res) => {
  const [products, customers, pending] = await Promise.all([
    db.product.count(), db.user.count({ where: { role:'customer' } }), db.order.count({ where: { status:'pending' } }),
  ]);
  res.json({ products, customers, pending });
});
api.get('/admin/customers', async (_req, res) => res.json(await db.user.findMany({
  where: { role:'customer' }, select: { id:true, name:true, email:true, _count:{ select:{orders:true} } },
  orderBy: [{name:'asc'},{id:'asc'}],
})));
api.get('/admin/products', async (_req, res) => res.json(await db.product.findMany({ include: { category: true },
  orderBy: { id: 'asc' } })));
async function productData(raw) {
  const categoryId = string(raw.categoryId, 'thể loại');
  if (!await db.category.findUnique({ where: { id: categoryId } })) fail(400, 'Thể loại chưa tồn tại.');
  if (typeof raw.visible !== 'boolean') fail(400, 'Trạng thái hiển thị không hợp lệ.');
  let releasedAt;
  if (raw.releasedAt !== undefined) {
    releasedAt = raw.releasedAt ? new Date(raw.releasedAt + 'T00:00:00.000Z') : null;
    if (releasedAt && (!Number.isFinite(+releasedAt) || releasedAt.toISOString().slice(0,10) !== raw.releasedAt))
      fail(400, 'Ngày phát hành không hợp lệ.');
  }
  return { name: string(raw.name, 'tên sách'), author: string(raw.author, 'tác giả'), description: string(raw.description,
      'mô tả', 4000), categoryId, price: number(raw.price, 0, 100000000, 'giá'), stock: number(raw.stock, 0, 1000000,
      'tồn kho'), visible: raw.visible, releasedAt };
}
api.post('/admin/products', async (req, res) => {
  const id = string(req.body.id, 'mã sách', 60);
  if (!/^[A-Za-z0-9_-]+$/.test(id)) fail(400, 'Mã sách chỉ gồm chữ Latin, số, gạch ngang hoặc gạch dưới.');
  res.status(201).json(await db.product.create({ data: { id, ...await productData(req.body) } }));
});
api.put('/admin/products/:id', async (req, res) => res.json(await db.product.update({ where: { id: req.params.id },
  data: await productData(req.body) })));
api.get('/admin/orders', async (_req, res) => res.json(await db.order.findMany({ orderBy: { createdAt: 'desc' },
  include: { user: { select: { name: true } } } })));
api.get('/admin/orders/:id', async (req, res) => res.json(await db.order.findUniqueOrThrow({
  where: { id: req.params.id }, include: withLines })));
api.patch('/admin/orders/:id', async (req, res) => res.json(await transition(req, req.body.status, true)));
api.get('/admin/report', async (req, res) => {
  let at;
  try { at = dateRange(req.query.from, req.query.to); } catch (e) { fail(400, e.message); }
  const events = await db.event.findMany({ where: { at }, include: { clicks: { select: { id: true }, take: 1 } } });
  const report = summarize(events, events.filter(e => e.type === 'impression' && e.clicks.length).map(e => e.id));
  report.recommendationClicks = events.filter(e => e.type === 'click').length;
  report.searchClicks = events.filter(e => e.type === 'search_click').length;
  report.recent = events.sort((a, b) => b.at - a.at).slice(0, 20).map(({ id, type, at, sessionId, productId, orderId,
    impressionId }) => ({ id, type, at, sessionId, productId, orderId, impressionId }));
  const products = await db.product.findMany({ where: { id: { in: report.top.map(e => e.productId) } }, select: { id: true,
      name: true } });
  report.top = report.top.map(e => ({ ...e, name: products.find(p => p.id === e.productId)?.name }));
  res.json(report);
});
api.use((_req, res) => res.status(404).json({ error: 'Không tìm thấy API.' }));
app.use((err, _req, res, _next) => {
  const status = err.code === 'P2002' ? 409 : err.code === 'P2025' ? 404 : err.status || 500;
  if (status >= 500) console.error('API', status, /^P[0-9]{4}$/.test(err.code) ? err.code : 'SERVER_ERROR');
  const message = status >= 500 ? 'Dịch vụ tạm thời không sẵn sàng.' : err.code === 'P2002' ? 'Mã hoặc email đã tồn tại.' :
    err.code === 'P2025' ? 'Không tìm thấy dữ liệu.' : err.message;
  if (err.retryAfter) res.set('Retry-After', String(err.retryAfter));
  res.status(status).json({ error: message, retryAfter: err.retryAfter, ...(err.cart ? { cart: err.cart } : {}) });
});
