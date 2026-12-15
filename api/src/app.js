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

import { installPublic,installContent } from './content.js';
import { installCatalog } from './catalog.js';
import { installManagement } from './management.js';
import { audit, guard, invalidate, settings } from './operations.js';
import { lowStock, statistics } from './statistics.js';

export const app = express();
const api = express.Router();
if (process.env.TRUST_PROXY === '1') app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use('/api', api);
api.use(express.json({ limit: '2mb' }));
api.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && (req.headers['sec-fetch-site'] === 'cross-site' || req.get('X-An-Nam-Request') !== '1')) return res.status(
    403).json({ error: 'Nguồn yêu cầu không hợp lệ.' });
  req.body ??= {};
  const send=res.json.bind(res);
  res.json=body=>{
    if(req.method!=='GET' && res.statusCode<400) void invalidate(/^\/api\/(admin|orders)(\/|$)/i.test(req.originalUrl));
    if(!req.originalUrl.startsWith('/api/admin/'))body=JSON.parse(JSON.stringify(body,(k,v)=>k==='cost'?undefined:v));
    return send(body);
  };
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
  if (req.method === 'GET' && !req.path.startsWith('/admin/') && !req.path.startsWith('/media/')) await db.$transaction(tx => touch(tx, req.visitor));
  next();
});

function customer(req, _res, next) { if (!req.user) fail(401, 'Vui lòng đăng nhập.');
  next(); }


api.get('/session', async (req, res) => {
  res.json({ user: req.user ? publicUser(req.user) : null });
});
installAuth(api);
installAccount(api, customer);
installPublic(api,customer);
api.get('/categories', async (_req, res) => res.json(await db.category.findMany({where:{visible:true},orderBy:[{position:'asc'},{name:'asc'}]})));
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
  const product = await db.product.findFirst({ where: { id: req.params.id, visible: true }, include: { category: true,publisher:true } });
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
  if(['visit','checkout','search'].includes(type)){
    const data={id:string(req.body.eventId,'mã sự kiện'),type};
    if(type==='search'){
      const term=string(req.body.keyword,'từ khóa').toLowerCase().replace(/\s+/g,' ');
      if(!/^[\p{L}\p{M}\d .'-]{1,80}$/u.test(term)||/(?:\d[ .-]*){7}/.test(term))return res.json({created:false});
      data.keyword=term;data.results=(await findBooks(term,'',1)).length;
    }
    return res.json({created:await db.$transaction(tx=>record(tx,req,data))});
  }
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
api.get('/favorites', customer, async (req, res) => {
  res.json(await db.product.findMany({
    where: { visible: true, favorites: { some: { userId: req.user.id } } },
    include: { category: true }, orderBy: [{ name: 'asc' }, { id: 'asc' }]
  }));
});
api.get('/favorites/:id', customer, async (req, res) => {
  const item = await db.favorite.findUnique({ where: { userId_productId: { userId: req.user.id, productId: req.params.id } } });
  res.json({ favorite: Boolean(item) });
});
api.put('/favorites/:id', customer, async (req, res) => {
  const productId = req.params.id;
  if (!await db.product.findFirst({ where: { id: productId, visible: true }, select: { id: true } })) fail(404, 'Không tìm thấy sách.');
  await db.$transaction(async tx=>{
    const saved=await tx.favorite.createMany({data:[{userId:req.user.id,productId}],skipDuplicates:true});
    if(saved.count)await record(tx,req,{id:randomUUID(),type:'favorite',productId});
  });
  res.json({ favorite: true });
});
api.delete('/favorites/:id', customer, async (req, res) => {
  await db.favorite.deleteMany({ where: { userId: req.user.id, productId: req.params.id } });
  res.json({ favorite: false });
});
api.get('/cart', customer, async (req, res) => res.json(await getCart(req.user.id,db,req.query.coupon)));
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
  include: { items: { ...withLines.items, include: { product: { select: { author: true, categoryId: true } } } } },
  orderBy: { createdAt: 'desc' } })));
api.get('/orders/:id', customer, async (req, res) => {
  const order = await db.order.findFirst({ where: { id: req.params.id, userId: req.user.id }, include: withLines });
  if (!order) fail(404, 'Không tìm thấy đơn.');
  res.json(order);
});
api.post('/orders/:id/cancel', customer, async (req, res) => res.json(await transition(req, 'cancelled')));
api.use('/admin',customer,guard);
api.get(['/admin/dashboard','/admin/reports','/admin/analytics'],statistics);
api.get('/admin/alerts',async(req,res)=>{
  const [low,pending,config]=await Promise.all([lowStock(),db.order.count({where:{status:'pending'}}),settings()]);
  res.json({threshold:config.minStock??5,low:low.length,pending,enabled:config.notifications!==false});
});
api.get('/admin/overview', async (_req, res) => {
  const [products, customers, pending] = await Promise.all([
    db.product.count(), db.user.count({ where: { role:'customer' } }), db.order.count({ where: { status:'pending' } }),
  ]);
  res.json({ products, customers, pending });
});
installCatalog(api);
installContent(api);
api.get('/admin/recommendations',async(req,res)=>{
  const user=req.query.userId?await db.user.findFirstOrThrow({where:{id:string(req.query.userId,'khách hàng'),role:'customer'}}):null;
  const [service,products,events,preview,history]=await Promise.all([
    fetch(new URL('/health',process.env.AI_URL||'http://127.0.0.1:8000'),{signal:AbortSignal.timeout(2000)}).then(r=>r.ok?r.json():null).catch(()=>null),
    db.product.count(),db.event.count({where:{type:{in:['view_product','add_to_cart','purchase']}}}),
    recommendations(user),
    db.audit.findMany({where:{action:'Huấn luyện TF-IDF'},orderBy:{at:'desc'},take:20})
  ]);
  res.json({service,products,events,preview,history});
});
api.post('/admin/recommendations/refit',async(req,res)=>{
  const products=await db.product.findMany({include:{category:true},orderBy:{id:'asc'}});
  if(!products.length)fail(409,'Chưa đủ dữ liệu sách.');
  const documents=products.map(p=>({id:p.id,category:p.category.name,description:p.description,author:p.author}));
  const response=await fetch(new URL('/internal/refit',process.env.AI_URL||'http://127.0.0.1:8000'),{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(documents),signal:AbortSignal.timeout(15000)
  }).catch(()=>null);
  if(!response?.ok)fail(503,'Dịch vụ chưa sẵn sàng.');
  const result=await response.json();
  await audit(db,req.user,'Huấn luyện TF-IDF',result.products+' đầu sách · '+result.features+' đặc trưng');
  res.json(result);
});
installManagement(api);
api.get('/admin/products',async(req,res)=>res.json(await db.product.findMany({include:{category:true},orderBy:{id:'asc'}})));
api.get('/admin/report', async (req, res) => {
  let at;
  try { at = dateRange(req.query.from, req.query.to); } catch (e) { fail(400, e.message); }
  const events = await db.event.findMany({ where: { at }, include: { clicks: { select: { id: true }, take: 1 } } });
  const report = summarize(events, events.filter(e => e.type === 'impression' && e.clicks.length).map(e => e.id));
  report.recommendationClicks = events.filter(e => e.type === 'click').length;
  report.searchClicks = events.filter(e => e.type === 'search_click').length;
  report.recent = events.sort((a, b) => b.at - a.at).slice(0, 20).map(({ type, at, productId, orderId }) => ({ type, at, productId, orderId }));
  const products = await db.product.findMany({ where: { id: { in: report.top.map(e => e.productId) } }, select: { id: true,
      name: true } });
  report.top = report.top.map(e => ({ ...e, name: products.find(p => p.id === e.productId)?.name }));
  res.json(report);
});
api.use((_req, res) => res.status(404).json({ error: 'Không tìm thấy API.' }));
app.use((err, _req, res, _next) => {
  const status = err.name==='PrismaClientValidationError'?400:err.code==='P2003'?400:err.code === 'P2002' ? 409 : err.code === 'P2025' ? 404 : err.status || 500;
  if (status >= 500) console.error('API', status, /^P[0-9]{4}$/.test(err.code) ? err.code : 'SERVER_ERROR');
  const message = err.name==='PrismaClientValidationError'?'Dữ liệu yêu cầu không hợp lệ.':err.code==='P2003'?'Mã liên kết không tồn tại.':status >= 500 ? 'Dịch vụ tạm thời không sẵn sàng.' : err.code === 'P2002' ? 'Trùng mã, ISBN, tên, đường dẫn hoặc email.' :
    err.code === 'P2025' ? 'Không tìm thấy dữ liệu.' : err.message;
  if (err.retryAfter) res.set('Retry-After', String(err.retryAfter));
  res.status(status).json({ error: message, retryAfter: err.retryAfter, ...(err.cart ? { cart: err.cart } : {}) });
});
