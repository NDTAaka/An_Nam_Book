import { once } from 'node:events';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { db, cache } from '../api/prisma/store.js';
import { app } from '../api/src/app.js';
import { client } from './http-client.mjs';

assert(/^\/bookstore_test_\d+$/.test(new URL(process.env.DATABASE_URL).pathname));
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const base = 'http://127.0.0.1:' + server.address().port + '/api';
const user = client(base),
  admin = client(base),
  guest = client(base);
async function ok(p) {
  const response = await p;
  assert(response.status < 300, JSON.stringify(response).slice(0, 150));
  return response.data;
}
const path = '/recommendations/personalized',
  exp = '/admin/experiments',
  jobs = '/admin/ai-evaluation';
const shelf = () => ok(user(path));
async function train() {
  const { id } = await ok(admin(jobs, 'POST', { kind: 'train' }));
  for (let n = 0; n < 80; n++) {
    await new Promise((r) => setTimeout(r, 250));
    const row = (await ok(admin(jobs))).runs.find((r) => r.id === id);
    if (row.status === 'done') return id;
    assert.notEqual(row.status, 'failed', row.error);
  }
  throw Error('Quá hạn huấn luyện');
}
async function activate(id) {
  await ok(admin(jobs + '/' + id + '/activate', 'POST', {}));
  assert.equal((await ok(admin(jobs))).active.id, id);
}
try {
  await cache.connect();
  for (const [actor, email] of [
    [user, 'ban0@demo.test'],
    [admin, 'admin@demo.test'],
  ])
    await ok(actor('/login', 'POST', { email, password: process.env.DEMO_PASSWORD }));
  for (const page of ['behavior', 'customer-segments', 'payments', 'experiments', 'ai-evaluation']) {
    assert.equal((await user('/admin/' + page)).status, 403);
  }
  await ok(user('/privacy', 'PUT', { enabled: false }));
  const request = { quantity: 1, eventId: randomUUID() };
  for (let i = 0; i < 2; i++) await ok(user('/cart/S001', 'POST', request));
  assert.equal((await ok(user('/cart'))).items[0].quantity, 1);
  assert.equal(await db.event.count({ where: { id: request.eventId } }), 0);
  assert.equal((await shelf()).recommendationId, undefined);
  await ok(user('/cart/S001', 'DELETE'));
  await ok(user('/privacy', 'PUT', { enabled: true }));
  for (const type of ['purchase', 'refund', 'payment_success', 'payment_failed'])
    assert.equal((await user('/events', 'POST', { eventId: randomUUID(), type })).status, 400);
  const view = (productId) => ({ eventId: randomUUID(), productId, type: 'view_product' });
  assert.equal((await ok(admin('/events', 'POST', view('S001')))).created, false);
  const events = [view('S001'), view('S002'), view('S003')];
  for (let i = 0; i < 2; i++)
    assert.deepEqual((await ok(user('/events/batch', 'POST', { events }))).rejected, []);
  assert.equal(await db.event.count({ where: { id: { in: events.map((e) => e.eventId) } } }), 3);
  const id = await train();
  await activate(id);
  await activate(await train());
  await activate(id);
  const initial = await shelf();
  assert(
    initial.items.length && !initial.degraded && initial.items.every((i) => !('score' in i || 'cost' in i)),
  );
  assert((await shelf()).cached);
  await ok(user('/events', 'POST', view('S007')));
  assert(!(await shelf()).cached);
  const experiment = await ok(
    admin(exp, 'POST', {
      name: 'QA ' + randomUUID(),
      baseline: 'popular',
      allocation: 50,
      metric: 'ctr',
      start: new Date(),
      end: new Date(Date.now() + 90000),
    }),
  );
  const result = await shelf();
  assert.equal(result.algorithm, (await shelf()).algorithm);
  const productId = result.items[0].id,
    impressionId = randomUUID();
  const batch = {
    events: [
      {
        type: 'impression',
        productId,
        eventId: impressionId,
        position: 1,
        recommendationId: result.recommendationId,
        version: result.version,
      },
      { type: 'click', productId, eventId: randomUUID(), impressionId },
    ],
  };
  for (let i = 0; i < 2; i++) assert.deepEqual((await ok(user('/events/batch', 'POST', batch))).rejected, []);
  const report = (await ok(admin(exp)))[0];
  assert.equal(report.groups.length, 1);
  assert.equal(report.groups[0].impressions, 1);
  assert.equal(report.groups[0].clicks, 1);
  const cart = await ok(user('/cart/' + productId, 'POST', { quantity: 1, eventId: randomUUID() }));
  await ok(user('/events', 'POST', { type: 'checkout', eventId: randomUUID() }));
  const sale = await ok(
    user('/orders', 'POST', {
      quote: cart.quote,
      requestId: randomUUID(),
      method: 'COD',
      delivery: {
        recipient: 'Thử nghiệm',
        phone: '0900000000',
        detail: 'Địa chỉ QA',
        provinceCode: '01',
        wardCode: '00004',
      },
    }),
  );
  const groups = async () => (await ok(admin(exp)))[0].groups[0];
  assert.equal((await groups()).carts, 1);
  assert.equal((await groups()).buyers || 0, 0);
  const change = (status) =>
    ok(admin('/admin/orders/' + sale.id, 'PATCH', { status, reason: 'Đối chiếu QA' }));
  for (const status of ['confirmed', 'preparing', 'shipping', 'delivered', 'completed']) await change(status);
  const money = sale.total - sale.shippingFee + sale.shippingDiscount;
  const day = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
  const query = '?from=' + day + '&to=' + day;
  const behavior = () => ok(admin('/admin/behavior' + query));
  const ledger = await ok(admin('/admin/payments/' + sale.id));
  assert.equal(ledger.status, 'paid');
  const found = await ok(admin('/admin/payments' + query + '&q=' + encodeURIComponent(ledger.id)));
  assert.equal(found.total, 1);
  assert.equal(found.rows[0].orderId, sale.id);
  assert.equal((await groups()).buyers, 1);
  assert.equal((await groups()).revenue, money);
  assert.equal((await behavior()).totals.revenue, money);
  assert.equal((await ok(admin('/admin/reports' + query))).stats.revenue, money);
  assert(!(await shelf()).items.some((p) => p.id === productId));
  await change('returned');
  assert.equal((await groups()).buyers || 0, 0);
  assert.equal((await groups()).revenue || 0, 0);
  assert.equal((await behavior()).totals.revenue, 0);
  assert.equal((await behavior()).steps.buyers, 0);
  assert.equal((await ok(admin('/admin/reports' + query))).stats.revenue, 0);
  await ok(admin(exp + '/' + experiment.id + '/stop', 'POST', {}));
  console.log('PASS liên kết A/B → giỏ → hoàn thành COD → doanh thu → trả hàng');
  const url = process.env.AI_URL;
  await shelf();
  process.env.AI_URL = 'http://127.0.0.1:1';
  assert((await shelf()).cached);
  await ok(user('/events', 'POST', view('S008')));
  const fallback = await shelf();
  assert(fallback.degraded && fallback.items.length > 0);
  await cache.disconnect();
  assert((await shelf()).items.length);
  process.env.AI_URL = url;
  assert(!(await shelf()).degraded);
  assert((await ok(guest(path))).items.length > 0);
  console.log(
    'PASS quyền, tắt theo dõi, giỏ lặp, sự kiện giả/lặp, train, rollback, chia nhóm A/B, cache, AI và Redis gián đoạn.',
  );
} finally {
  if (cache?.isOpen) await cache.disconnect();
  server.close();
  await db.$disconnect();
}
