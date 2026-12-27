import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { db } from '../api/prisma/store.js';
import { client } from './http-client.mjs';
import { app } from '../api/src/app.js';
import { expire } from '../api/src/payments.js';
import { vnQuery } from '../api/src/gateways.js';

assert(/^\/bookstore_test_\d+$/.test(new URL(process.env.DATABASE_URL).pathname));
const env = process.env;
Object.assign(env, {
  PAYMENT_PUBLIC_ORIGIN: 'https://qa.invalid',
  VNPAY_TMN_CODE: randomUUID().slice(0, 8),
  VNPAY_HASH_SECRET: randomUUID(),
  MOMO_SECRET_KEY: randomUUID(),
  MOMO_ACCESS_KEY: randomUUID(),
  MOMO_PARTNER_CODE: randomUUID(),
});
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const base = 'http://127.0.0.1:' + server.address().port + '/api';
const original = global.fetch;
global.fetch = async (url, opts) => {
  if (String(url).startsWith(base)) return original(url, opts);
  assert(String(url).startsWith('https://test-payment.momo.vn/'));
  const body = JSON.parse(opts.body);
  const attempt = await db.paymentAttempt.findUnique({
    where: { id: body.orderId },
    include: { payment: true },
  });
  return Response.json({
    ...body,
    amount: body.amount ?? attempt?.payment.amount,
    resultCode: 0,
    transId: 1234,
    payUrl: 'https://test-payment.momo.vn/mock',
  });
};
const c = client(base),
  a = client(base);
async function ok(p) {
  const r = await p;
  assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 100));
  return r.data;
}
async function order(method) {
  const cart = await ok(c('/cart/S009', 'POST', { quantity: 1, eventId: randomUUID() }));
  const o = await ok(
    c('/orders', 'POST', {
      method,
      requestId: randomUUID(),
      quote: cart.quote,
      delivery: {
        recipient: 'Thử nghiệm',
        phone: '0900000000',
        detail: 'Số 1',
        provinceCode: '01',
        wardCode: '00004',
      },
    }),
  );
  const path = '/payments/' + o.id;
  return { o, path, ...(await ok(c(path + '/start', 'POST', {}))) };
}
function callback({ id, o }, code = '00', amount = o.total, valid = true) {
  const fields = {
    vnp_TxnRef: id,
    vnp_TmnCode: env.VNPAY_TMN_CODE,
    vnp_Amount: amount * 100,
    vnp_TransactionNo: id,
    vnp_ResponseCode: code,
    vnp_TransactionStatus: code,
  };
  const q = vnQuery(fields);
  const sig = createHmac('sha512', env.VNPAY_HASH_SECRET).update(q).digest('hex');
  return ok(c('/payments/ipn/VNPAY?' + q + '&vnp_SecureHash=' + (valid ? sig : 'bad')));
}
try {
  for (const [who, email] of [
    [a, 'admin@demo.test'],
    [c, 'ban1@demo.test'],
  ])
    await ok(who('/login', 'POST', { email, password: env.DEMO_PASSWORD }));
  const v = await order('VNPAY');
  assert.equal((await callback(v, '00', 1)).RspCode, '04');
  assert.equal((await callback(v, '00', v.o.total, false)).RspCode, '97');
  assert.equal((await a('/admin/orders/' + v.o.id, 'PATCH', { payment: 'paid' })).status, 409);
  await callback(v, '24');
  const retry = await ok(c(v.path + '/start', 'POST', {}));
  assert.notEqual(v.id, retry.id);
  const twice = await Promise.all([1, 2].map(() => callback({ ...v, ...retry })));
  assert.deepEqual(twice.map((r) => r.RspCode).sort(), ['00', '02']);
  await callback(v, '01');
  assert.equal((await ok(a('/admin' + v.path))).status, 'paid');
  const late = await order('VNPAY');
  await db.payment.update({ where: { orderId: late.o.id }, data: { expiresAt: new Date(0) } });
  await expire();
  await callback(late);
  assert.equal((await ok(a('/admin' + late.path))).attempts[0].status, 'review');
  assert.equal((await ok(c('/orders/' + late.o.id))).status, 'cancelled');
  const m = await order('MOMO');
  await ok(c(m.path + '/query', 'POST', {}));
  await ok(a('/admin/orders/' + m.o.id, 'PATCH', { status: 'cancelled', reason: 'Thử hoàn' }));
  const refund = (amount, expectedRefunded) =>
    a('/admin' + m.path + '/refund', 'POST', { amount, expectedRefunded, reason: 'Hoàn thử' });
  const first = Math.floor(m.o.total / 2);
  await ok(refund(first, 0));
  assert.equal((await ok(a('/admin' + m.path))).status, 'partially_refunded');
  assert.equal((await refund(first, 0)).status, 409);
  await ok(refund(m.o.total - first, first));
  assert.equal((await ok(a('/admin' + m.path))).status, 'refunded');
  console.log(
    'PASS signed IPN, mismatch, duplicate, retry, late success, expiry, simulated MoMo query, partial refund, stale retry and full refund',
  );
} finally {
  global.fetch = original;
  server.close();
  await db.$disconnect();
}
