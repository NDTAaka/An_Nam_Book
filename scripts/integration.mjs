import {seedReportCase} from './report-fixture.mjs';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { db, cache } from '../api/prisma/store.js';
import { app } from '../api/src/app.js';
import { client } from './http-client.mjs';
import { accountChecks } from './account-checks.mjs';

if (!/^\/bookstore_test_\d+$/.test(new URL(process.env.DATABASE_URL).pathname)) throw Error(
  'Chỉ chạy với database thử riêng bookstore_test_<số>.');
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const base = 'http://127.0.0.1:' + server.address().port + '/api';
const a = client(base),
  b = client(base),
  admin = client(base),
  guest = client(base);
const product = id => db.product.findUniqueOrThrow({ where: { id } });
const success = async promise => { const r = await promise;
  assert.ok(r.status >= 200 && r.status < 300, JSON.stringify(r)); return r.data; };
const add = (who, id, quantity, eventId = randomUUID()) => success(who('/cart/' + id, 'POST', { quantity, eventId }));
const order = async who => ({ delivery: { recipient: 'Khách thử', phone: '0900000000', detail: 'Thôn thử',
  provinceCode: '01', wardCode: '00004' }, quote: (await success(who('/cart'))).quote, requestId: randomUUID() });
try {
  assert.equal((await success(guest('/products'))).length, 10);
  await db.product.update({ where: { id: 'S001' }, data: { name: 'Tên mới từ PostgreSQL' } });
  assert.equal((await success(guest('/products/S001'))).name, 'Tên mới từ PostgreSQL');
  assert.equal((await guest('/products/khong-co')).status, 404);
  for (const [who, email] of [
      [a, 'ban0@demo.test'],
      [b, 'ban1@demo.test'],
      [admin, 'admin@demo.test']
    ]) await success(who('/login', 'POST', { email, password: process.env.DEMO_PASSWORD }));
  assert.equal((await a('/admin/products')).status, 403);
  assert.equal((await guest('/cart')).status, 401);
  const eid = randomUUID();
  await add(a, 'S001', 2, eid);
  await add(a, 'S001', 2, eid);
  assert.equal((await success(a('/cart'))).total, 160000);
  assert.equal((await success(b('/cart'))).total, 0);
  await success(a('/cart/S001', 'PUT', { quantity: 1 }));
  await add(b, 'S001', 1);
  await db.product.update({ where: { id: 'S001' }, data: { stock: 1 } });
  const requests = await Promise.all([a,b].map(order));
  const results = await Promise.all([a, b].map((who, i) => who('/orders', 'POST', requests[i])));
  assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
  const w = results.findIndex(r => r.status === 200),
    winner = [a, b][w],
    loser = [b, a][w],
    original = results[w].data;
  assert.equal((await success(winner('/orders', 'POST', requests[w]))).id, original.id);
  assert.equal((await product('S001')).stock, 0);
  assert.equal((await loser('/orders/' + original.id)).status, 404);
  await Promise.all([1, 2].map(() => success(winner('/orders/' + original.id + '/cancel', 'POST'))));
  assert.equal((await product('S001')).stock, 1);
  await add(loser, 'S002', 1);
  const stock2 = (await product('S002')).stock;
  await db.product.update({ where: { id: 'S002' }, data: { stock: 0 } });
  assert.equal((await loser('/orders', 'POST', await order(loser))).status, 409);
  assert.equal((await product('S001')).stock, 1);
  await db.product.update({ where: { id: 'S002' }, data: { stock: stock2 } });
  const req = await order(loser);
  const coupon = await success(admin('/admin/coupons', 'POST', {
    code: 'QA' + randomUUID().slice(0,8).toUpperCase(), books: ['S001'], kind: 'percent',
    value: 10, minimum: 0, quota: 1, perUser: 1, visible: true,
    start: new Date(Date.now()-60000), end: new Date(Date.now()+60000)
  }));
  req.coupon = coupon.code;
  req.quote = (await success(loser('/cart?coupon=' + coupon.code))).quote;
  const twins = await Promise.all([1, 2].map(() => success(loser('/orders', 'POST', req))));
  assert.equal(twins[0].id, twins[1].id);
  assert.equal(twins[0].items.length, 2);
  assert.deepEqual(twins[0].items.map(i=>i.lineDiscount), [8000, 0]);
  assert.equal(twins[0].total,157000);
  assert.equal(await db.event.count({ where: { orderId: twins[0].id, type: 'purchase' } }), 1);
  await success(admin('/admin/orders/' + twins[0].id, 'PATCH', { status: 'confirmed' }));
  assert.equal((await loser('/orders/' + twins[0].id + '/cancel', 'POST')).status, 409);
  const orderPath = '/admin/orders/' + twins[0].id;
  assert.equal((await admin(orderPath, 'PATCH', { status: 'completed' })).status, 409);
  for (const status of ['preparing','shipping','delivered','completed']) {
    const updated = await success(admin(orderPath, 'PATCH', { status }));
    assert.equal(updated.status, status);
  }
  const detail = await success(admin(orderPath));
  assert.match(detail.code, /^ANS-\d{8}-\d{4,}$/);
  assert.equal(detail.payment, 'paid');
  assert.equal(detail.history.length, 6);
  assert.equal(await db.movement.count({ where: { orderId: detail.id, kind: 'sale' } }), detail.items.length);
  assert.equal((await admin(orderPath, 'PATCH', { tracking:'stale', expectedRevision:0 })).status, 409);
  const today = new Date(Date.now()+7*3600000).toISOString().slice(0,10);
  const reportPath = '?from='+today+'&to='+today;
  const paid = await success(admin('/admin/reports'+reportPath));
  assert.equal(paid.stats.revenue,157000);
  assert.deepEqual(paid.titles.map(row=>row.revenue).sort((a,b)=>a-b),[72000,85000]);
  const reversed = await success(admin(orderPath, 'PATCH', {
    status:'returned', reason:'Hoàn hàng kiểm thử', expectedRevision:detail.revision
  }));
  assert.equal(reversed.payment, 'refund_pending');
  assert.equal((await success(loser('/orders/' + detail.id))).payment, 'refund_pending');
  assert.equal((await success(admin(orderPath, 'PATCH', { payment:'refunded' }))).payment, 'refunded');
  await success(admin(orderPath, 'PATCH', { payment:'refunded' }));
  assert.equal(await db.movement.count({ where: { orderId:detail.id, kind:'return' } }), detail.items.length);
  assert.equal((await success(admin('/admin/dashboard'+reportPath))).stats.revenue, 0);
  const searches = await Promise.all([1,2].map(()=>success(a('/events','POST',{
    type:'search',eventId:randomUUID(),keyword:'Lịch sử'
  }))));
  assert.equal(searches.filter(r=>r.created).length,1);
  const imp = { type: 'impression', eventId: randomUUID(), productId: 'S003', position: 2, version: 'popular-v1' };
  await success(a('/events', 'POST', imp));
  assert.equal((await success(a('/events', 'POST', imp))).created, false);
  const click = { type: 'click', eventId: randomUUID(), impressionId: imp.eventId, productId: imp.productId };
  assert.equal((await b('/events', 'POST', click)).status, 400);
  await success(a('/events', 'POST', click));
  const saved = await db.event.findUnique({ where: { id: click.eventId } });
  assert.equal(saved.position, 2);
  assert.equal(saved.version, imp.version);
  if (!cache) throw Error('Cần Redis cho kiểm thử cache.');
  await cache.connect();
  const fresh = await success(guest('/recommendations'));
  assert.equal(fresh.version, 'popular-v1');
  assert.ok((await success(guest('/recommendations'))).cached);
  const id = fresh.items[0].id;
  await db.product.update({ where: { id }, data: { visible: false } });
  assert.ok(!(await success(guest('/recommendations'))).items.some(x => x.id === id));
  await success(a('/events', 'POST', { type: 'view_product', productId: 'S004', eventId: randomUUID() }));
  const personal = await success(a('/recommendations'));
  assert.match(personal.version, /^tfidf/);
  assert.equal((await success(a('/recommendations'))).cached, true);
  const before = process.env.AI_URL;
  process.env.AI_URL = 'http://127.0.0.1:1';
  await success(a('/events', 'POST', { type: 'view_product', productId: 'S005', eventId: randomUUID() }));
  const fallback = await success(a('/recommendations'));
  assert.equal(fallback.version, 'popular-v1');
  assert.equal(fallback.cached, false);
  await cache.disconnect();
  assert.ok((await success(a('/recommendations'))).items.length > 0);
  await add(a, 'S006', 1);
  await success(a('/orders', 'POST', await order(a)));
  process.env.AI_URL = before;
  await seedReportCase(db);
  const report = await success(admin('/admin/report?from=2000-01-01&to=2000-01-02'));
  assert.deepEqual([report.viewed,report.added,report.bought,report.conversion,report.impressions,report.clicked,report.ctr], [10,4,2,0.2,20,3,0.15]);
  const empty = await success(admin('/admin/report?from=2000-01-03&to=2000-01-03'));
  assert.equal(empty.viewed, 0);
  assert.equal(empty.ctr, 0);
  assert.equal((await admin('/admin/report?from=sai&to=2000-01-01')).status, 400);
  const insights = await success(admin('/admin/analytics?from=2000-01-01&to=2000-01-02'));
  assert.deepEqual(insights.funnel, [10,4,0,0]);
  assert.equal(insights.abandonment, 50);
  assert.equal(insights.buyingSessions, 2);
  assert.deepEqual([insights.impressionCount, insights.clickCount, insights.ctr], [20,6,15]);
  const evaluate = '/admin/recommendations/evaluate?from=2000-01-02&to=2000-01-02';
  assert.equal((await a(evaluate)).status,403);
  assert.equal((await success(admin(evaluate))).users,0);
  await db.product.updateMany({ data:{ createdAt:new Date('1999-12-01'), visible:true } });
  await db.order.update({ where:{ id:'report-order-0' }, data:{ status:'completed', payment:'paid' } });
  const score = await success(admin(evaluate));
  assert.equal(score.users,1);
  assert.deepEqual(score.rows.map(r=>r.method),['popular','content','hybrid']);
  assert.equal(score.rows[2].ndcg,1);
  await accountChecks(db,a,b,success);
  await success(a('/logout', 'POST'));
  assert.equal((await a('/cart')).status, 401);
  console.log('PASS: danh mục, quyền, giỏ, tranh tồn, rollback, đặt/hủy lặp, sự kiện, cache, AI và fallback.');
} finally {
  if (cache?.isOpen) await cache.disconnect();
  await db.$disconnect();
  await new Promise(resolve => server.close(resolve));
}
