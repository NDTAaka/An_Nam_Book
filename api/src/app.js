import {installCallbacks,installPayments} from './payments.js';
import {installResearch} from './research.js';
import {installExperiments} from './experiments.js';
import {installSegments} from './segments.js';
import {installShelves,shelf} from './suggestions.js';
import express from 'express';
import { randomUUID } from 'node:crypto';
import { db } from '../prisma/store.js';
import { fail, string, number, publicUser } from './security.js';
import { record, touch, searchKeyword } from './events.js';
import { changeCart, checkout, getCart, transition, withLines } from './commerce.js';
import { behaviorReport } from './behavior.js';
import { evaluate } from './evaluation.js';
import { recommendations } from './recommend.js';
import { dateRange, summarize } from './metrics.js';

import { installAuth, sessionUser } from './auth.js';
import { discountPercent } from './discounts.js';
import { cover } from './book-business.js';
import { findBooks, discovery, catalogPage, publicFields } from './search.js';
import { installAccount } from './addresses.js';

import { installPublic,installContent } from './content.js';
import { installCatalog } from './catalog.js';
import { installManagement } from './management.js';
import { audit, guard, invalidate, settings, paging } from './operations.js';
import { lowStock, statistics } from './statistics.js';

export const app = express();
const api = express.Router();
const privateKeys = new Set(['cost','source','sourceUrl','sourceCoverUrl','viocrImageId','categoryInferred','supplierId','origin','importInfo','imageData','publication']);
if (process.env.TRUST_PROXY === '1') app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use('/api', api);
api.use(express.json({ limit: '2mb' }));
installCallbacks(api);
api.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && (req.headers['sec-fetch-site'] === 'cross-site' || req.get('X-An-Nam-Request') !== '1')) return res.status(
    403).json({ error: 'Nguồn yêu cầu không hợp lệ.' });
  req.body ??= {};
  const send=res.json.bind(res);
  res.json=body=>{
    if(req.method!=='GET' && res.statusCode<400) void invalidate(/^\/api\/(admin|orders)(\/|$)/i.test(req.originalUrl));
    if (!req.originalUrl.startsWith('/api/admin/')) {
      body = JSON.parse(JSON.stringify(body, (key, value) => {
        if (privateKeys.has(key)) return undefined;
        if (value?.name && Object.hasOwn(value, 'listPrice') && Object.hasOwn(value, 'stock')) {
          return { ...value, discountPercent: discountPercent(value.price, value.listPrice) };
        }
        return value;
      }));
    }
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
  if (req.method === 'GET' && (req.path === '/shop' || req.path.startsWith('/media/'))) return next();
  const cookies = Object.fromEntries((req.headers.cookie || '').split(';').map(part => part.trim().split('=')));
  req.visitor = cookies.visitor;
  if (!/^[0-9a-f-]{36}$/.test(req.visitor || '')) {
    req.visitor = randomUUID();
    res.cookie('visitor', req.visitor, { ...options, secure: options.secure || req.secure, maxAge: 30 * 86400000 });
  }
  req.token = cookies.session;
  if (req.token) req.user = await sessionUser(req.token);
  req.noTrack = cookies.analytics==='off' || req.get('Sec-GPC')==='1' || Boolean(req.user && (req.user.role!=='customer'||!req.user.analytics));
  if (!req.noTrack && req.method === 'GET' && !req.path.startsWith('/admin/') && !req.path.startsWith('/media/') && !req.path.endsWith('/cover')) await db.$transaction(tx => touch(tx, req.visitor));
  next();
});

function customer(req, _res, next) { if (!req.user) fail(401, 'Vui lòng đăng nhập.');
  next(); }


api.get('/session', async (req, res) => {
  res.json({ user: req.user ? publicUser(req.user) : null, analytics: !req.noTrack });
});
api.put('/privacy',async(req,res)=>{
  const enabled=req.body.enabled;
  if(typeof enabled!=='boolean')fail(400,'Lựa chọn không hợp lệ.');
  if(req.user?.role==='customer')await db.user.update({where:{id:req.user.id},data:{analytics:enabled,revision:{increment:1}}});
  res.cookie('analytics',enabled?'on':'off',{...options,maxAge:31536000000}).json({enabled});
});
installAuth(api);
installAccount(api, customer);
installPublic(api,customer);
api.get('/categories', async (_req, res) => {
  const categories = await db.category.findMany({
    where:{visible:true,products:{some:{visible:true}}},
    include:{_count:{select:{products:{where:{visible:true}}}}},
    orderBy:[{position:'asc'},{name:'asc'}],
  });
  res.json(categories.map(({_count,...c})=>({...c,count:_count.products})));
});
api.get('/books/:id/cover', cover);
api.get('/products', async (req, res) => {
  const result=await catalogPage(req.query);
  res.json(req.query.paged==='1'?result:result.rows);
});
api.get('/search', async (req, res) => {
  const term = String(req.query.q || '').trim().slice(0, 180);
  res.json(term ? { categories: [], books: await findBooks(term, '', 6) } : await discovery());
});
api.get('/products/:id', async (req, res) => {
  const product = await db.product.findFirst({ where: { id: req.params.id, visible: true }, select:publicFields });
  if (!product) fail(404, 'Không tìm thấy sách.');
  res.json(product);
});
installShelves(api);
api.get('/recommendations', async (req, res) => {
  const result=await recommendations(req.noTrack?null:req.user);
  res.json({...result,items:result.items.map(({score:_score,...book})=>book)});
});
api.get('/bestsellers', async (req, res) => {
  const period = req.query.period || 'all';
  if (!['all','month'].includes(period)) fail(400, 'Kỳ xếp hạng không hợp lệ.');
  const today = new Date(Date.now() + 7 * 3600000).toISOString().slice(0,10);
  const order = { status: 'completed', payment: 'paid' };
  if (period === 'month') order.createdAt = dateRange(today.slice(0,7) + '-01', today);
  const sales = await db.orderItem.groupBy({
    ...paging({...req.query,size:req.query.size || 20}),
    by: ['productId'], where: { order, product: { visible: true } }, _sum: { quantity: true },
    orderBy: [{ _sum: { quantity: 'desc' } }, { productId: 'asc' }],
  });
  const products = await db.product.findMany({
    where: { visible: true, id: { in: sales.map(row => row.productId) } }, select: publicFields,
  });
  const books = new Map(products.map(book => [book.id, book]));
  res.json(sales.filter(row => books.has(row.productId)).map(row => ({ ...books.get(row.productId), sold: row._sum.quantity })));
});
async function ingest(req,body){
  if(req.noTrack)return false;
  const type=body.type;
  const data={id:string(body.eventId,'mã sự kiện',100),type,source:'web'};
  if(['mobile','desktop','tablet'].includes(body.device))data.device=body.device;
  if(['home','catalog','detail','cart','checkout','account','other'].includes(body.pageType))data.pageType=body.pageType;
  if(type==='search'){
    data.keyword=searchKeyword(body.keyword);
    if(!data.keyword)return false;
    data.results=(await findBooks(data.keyword,'',1)).length;
  }else if(['view_category','filter_product'].includes(type)){
    if(body.categoryId){
      const category=await db.category.findFirst({where:{id:string(body.categoryId,'danh mục'),visible:true}});
      if(!category) return false;
      data.categoryId=category.id;
    } else if(type==='view_category') return false;
    if(type==='filter_product')data.metadata={price:Boolean(body.price),sort:['asc','desc','new'].includes(body.sort)?body.sort:null};
  }else if(['view_product','impression','click','search_click'].includes(type)){
    data.productId=string(body.productId,'mã sách');
    const product=await db.product.findFirst({where:{id:data.productId,visible:true},select:{categoryId:true}});
    if(!product)fail(404,'Không tìm thấy sách.');
    data.categoryId=product.categoryId;
    if(type==='impression'){
      data.position=number(body.position,1,20,'vị trí');
      data.version=string(body.version,'phiên bản');
      if(body.recommendationId)data.recommendationId=string(body.recommendationId,'gợi ý');
    }
    if(type==='click')data.impressionId=string(body.impressionId,'lượt hiển thị');
  }else if(!['visit','checkout'].includes(type))fail(400,'Loại sự kiện không hợp lệ.');
  return db.$transaction(tx=>record(tx,req,data));
}
api.post('/events',async(req,res)=>res.json({created:await ingest(req,req.body)}));
api.post('/events/batch',async(req,res)=>{
  const items=req.body.events;
  if(!Array.isArray(items)||items.length>20)fail(400,'Tối đa 20 sự kiện.');
  const rejected=[];
  for(const item of items){
    try{await ingest(req,item||{})}catch(e){if(!e.status||e.status>=500)throw e; rejected.push(item?.eventId)}
  }
  res.json({rejected});
});
api.get('/favorite-ids', customer, async (req, res) => {
  const rows = await db.favorite.findMany({ where: { userId:req.user.id,product:{visible:true} }, select:{productId:true} });
  res.json(rows.map(r=>r.productId));
});
api.get('/favorites', customer, async (req, res) => {
  res.json(await db.product.findMany({
    where: { visible: true, favorites: { some: { userId: req.user.id } } },
    select: publicFields, orderBy: [{ name: 'asc' }, { id: 'asc' }]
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
  await db.$transaction(async tx=>{
    const productId=req.params.id;
    if((await tx.favorite.deleteMany({where:{userId:req.user.id,productId}})).count)
      await record(tx,req,{id:randomUUID(),type:'remove_favorite',productId});
  });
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
const customerLines = {
  ...withLines.items,
  include:{product:{select:{visible:true,author:true,categoryId:true,coverUrl:true}}}
};
function receipt(order) {
  for(const item of order.items){
    const product=item.product;
    if(!product?.visible){
      item.product=null;
      item.coverUrl=null;
    } else if(item.coverUrl?.startsWith('/api/books/') && item.coverUrl!==product.coverUrl){
      item.coverUrl=product.coverUrl;
    }
  }
  return order;
}
api.get('/orders', customer, async (req, res) => res.json((await db.order.findMany({ where: { userId: req.user.id },
  include: {items:customerLines},
  orderBy: { createdAt: 'desc' } })).map(receipt)));
api.get('/orders/:id', customer, async (req, res) => {
  const order = await db.order.findFirst({ where: { id: req.params.id, userId: req.user.id }, include: {
    items:customerLines, history: { orderBy: { at: 'asc' }, select: { status: true, payment: true, at: true } }
  } });
  if (!order) fail(404, 'Không tìm thấy đơn.');
  res.json(receipt(order));
});
api.post('/orders/:id/cancel', customer, async (req, res) => res.json(await transition(req, 'cancelled')));
api.use('/admin',customer,guard);
installPayments(api,customer);
installResearch(api);
installSegments(api);
installExperiments(api);
api.get('/admin/behavior',behaviorReport);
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
api.get('/admin/recommendations/evaluate', evaluate);
api.get('/admin/recommendations',async(req,res)=>{
  const user=req.query.userId?await db.user.findFirstOrThrow({where:{id:string(req.query.userId,'khách hàng'),role:'customer'}}):null;
  const [service,products,events,preview,history]=await Promise.all([
    fetch(new URL('/health',process.env.AI_URL||'http://127.0.0.1:8000'),{signal:AbortSignal.timeout(2000)}).then(r=>r.ok?r.json():null).catch(()=>null),
    db.product.count(),db.event.count({where:{type:{in:['view_product','add_to_cart','purchase']}}}),
    shelf({user,visitor:req.visitor,params:{},query:{},noTrack:user?.analytics===false},'personalized',true),
    db.audit.findMany({where:{action:'Huấn luyện TF-IDF'},orderBy:{at:'desc'},take:20})
  ]);
  res.json({service,products,events,preview,history});
});
api.post('/admin/recommendations/refit',async(req,res)=>{
  const products=await db.product.findMany({where:{deletedAt:null,source:{not:'DEMO'}},include:{category:true},orderBy:{id:'asc'}});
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
api.get('/admin/products',async(req,res)=>res.json(await db.product.findMany({...paging(req.query),include:{category:true},orderBy:{id:'asc'}})));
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
