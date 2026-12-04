import express from 'express';
import { randomUUID, randomBytes } from 'node:crypto';
import { db } from '../prisma/store.js';
import { fail, string, number, publicUser, digest, matches, hashPassword } from './security.js';
import { record, touch } from './events.js';
import { changeCart, checkout, getCart, transition, withLines } from './commerce.js';
import { recommendations } from './recommend.js';
import { dateRange, summarize } from './metrics.js';

export const app = express();
const api = express.Router();
app.disable('x-powered-by');
app.use('/api', api);
api.use(express.json({ limit: '32kb' }));
api.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.headers['sec-fetch-site'] === 'cross-site') return res.status(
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
    res.cookie('visitor', req.visitor, { ...options, maxAge: 30 * 86400000 });
  }
  req.token = cookies.session;
  if (req.token) {
    const session = await db.loginSession.findUnique({ where: { tokenHash: digest(req.token) }, include: { user: true } });
    if (session && session.expiresAt > new Date()) req.user = session.user;
  }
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
async function signIn(req, res, user) {
  const token = randomBytes(32).toString('hex');
  if (req.token) await db.loginSession.deleteMany({ where: { tokenHash: digest(req.token) } });
  await db.loginSession.create({ data: { tokenHash: digest(token), userId: user.id, expiresAt: new Date(Date.now() + 7 *
        86400000) } });
  res.cookie('session', token, { ...options, maxAge: 7 * 86400000 });
  res.cookie('visitor', randomUUID(), { ...options, maxAge: 30 * 86400000 });
  res.json(publicUser(user));
}
api.post('/login', async (req, res) => {
  const email = string(req.body.email, 'email').toLowerCase(),
    password = string(req.body.password, 'mật khẩu', 256);
  const user = await db.user.findUnique({ where: { email } });
  if (!user || !await matches(password, user.passwordHash)) fail(401, 'Email hoặc mật khẩu chưa đúng.');
  await signIn(req, res, user);
});
api.post('/register', async (req, res) => {
  const email = string(req.body.email, 'email').toLowerCase(),
    password = string(req.body.password, 'mật khẩu', 256);
  if (!/^\S+@\S+\.\S+$/.test(email) || password.length < 10) fail(400, 'Cần email hợp lệ và mật khẩu ít nhất 10 ký tự.');
  const user = await db.user.create({ data: { email, passwordHash: await hashPassword(password), name: string(req.body.name,
        'họ tên') } });
  await signIn(req, res, user);
});
api.post('/logout', async (req, res) => {
  if (req.token) await db.loginSession.deleteMany({ where: { tokenHash: digest(req.token) } });
  res.clearCookie('session', options).clearCookie('visitor', options).json({ ok: true });
});
api.get('/categories', async (_req, res) => res.json(await db.category.findMany({ orderBy: { name: 'asc' } })));
api.get('/products', async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 180),
    categoryId = String(req.query.category || '');
  const where = { visible: true, ...(categoryId ? { categoryId } : {}), ...(q ? { OR: ['name', 'author'].map(field => ({
        [field]: { contains: q, mode: 'insensitive' } })) } : {}) };
  res.json(await db.product.findMany({ where, include: { category: true }, orderBy: { id: 'asc' } }));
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
  if (!['view_product', 'impression', 'click'].includes(type)) fail(400, 'Loại sự kiện không hợp lệ.');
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
api.get('/orders', customer, async (req, res) => res.json(await db.order.findMany({ where: { userId: req.user.id },
  orderBy: { createdAt: 'desc' } })));
api.get('/orders/:id', customer, async (req, res) => {
  const order = await db.order.findFirst({ where: { id: req.params.id, ...(req.user.role === 'admin' ? {} : { userId: req
          .user.id }) }, include: withLines });
  if (!order) fail(404, 'Không tìm thấy đơn.');
  res.json(order);
});
api.post('/orders/:id/cancel', customer, async (req, res) => res.json(await transition(req, 'cancelled')));
api.use('/admin', customer, admin);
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
api.patch('/admin/orders/:id', async (req, res) => res.json(await transition(req, req.body.status)));
api.get('/admin/report', async (req, res) => {
  let at;
  try { at = dateRange(req.query.from, req.query.to); } catch (e) { fail(400, e.message); }
  const events = await db.event.findMany({ where: { at }, include: { clicks: { select: { id: true }, take: 1 } } });
  const report = summarize(events, events.filter(e => e.type === 'impression' && e.clicks.length).map(e => e.id));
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
  if (status >= 500) console.error(err);
  const message = status >= 500 ? 'Dịch vụ tạm thời không sẵn sàng.' : err.code === 'P2002' ? 'Mã hoặc email đã tồn tại.' :
    err.code === 'P2025' ? 'Không tìm thấy dữ liệu.' : err.message;
  res.status(status).json({ error: message });
});
