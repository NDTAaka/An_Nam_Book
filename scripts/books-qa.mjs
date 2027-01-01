// Run only against a separately restored backup. Never load configured mail or payment services.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { client } from './http-client.mjs';
const database = process.env.BOOKS_TEST_DB;
assert(/^book_qa_\d+$/.test(database));
const url = new URL(process.env.DATABASE_URL);
assert.equal(url.hostname, 'db');
url.pathname = '/' + database;
process.env.DATABASE_URL = url.href;
for (const key of Object.keys(process.env)) {
  if (/^(SMTP_|MAIL_|VNPAY_|MOMO_|PAYMENT_)/.test(key)) delete process.env[key];
}
const { db, connectCache, cache } = await import('../api/prisma/store.js');
const { app } = await import('../api/src/app.js');
const [info] = await db.$queryRaw`SELECT current_database() AS name`;
assert.equal(info.name, database);
connectCache();
const serve = process.argv.includes('--serve');
const server = app.listen(serve ? 3001 : 0, serve ? '0.0.0.0' : '127.0.0.1');
server.prependListener('request', (_req, res) => res.setHeader('X-Books-QA', database));
await once(server, 'listening');
const host = 'http://127.0.0.1:' + server.address().port;
async function ok(response, status = 200) {
  const r = await response;
  assert.equal(r.status, status, JSON.stringify([r.status, r.data?.error]));
  return r.data;
}
if (serve) console.log('QA', database);
else
  try {
    const admin = client(host + '/api'),
      user = client(host + '/api');
    await ok(admin('/login', 'POST', { email: 'admin@demo.test', password: process.env.DEMO_PASSWORD }));
    await ok(user('/login', 'POST', { email: 'ban1@demo.test', password: process.env.DEMO_PASSWORD }));
    await ok(user('/admin/books'), 403);
    await ok(user('/admin/books/business', 'PATCH', { rows: [] }), 403);
    await ok(user('/admin/products/fahasa_262', 'PUT', {}), 403);
    const { total, rows } = await ok(admin('/admin/books?source=FAHASA&status=visible'));
    assert.equal(total, 1000);
    assert.equal(rows.length, 20);
    const overview = await ok(admin('/admin/overview'));
    assert.equal(overview.products, 1200);
    const id = 'fahasa_262',
      path = '/products/' + id,
      book = await ok(user(path));
    assert.equal(book.price, 59000);
    assert.equal(book.listPrice, 69000);
    assert.equal(book.discountPercent, 14);
    assert.equal((await ok(user('/products/fahasa_465'))).discountPercent, null);
    assert.equal((await ok(user('/bestsellers'))).length, 0);
    const image = await fetch(host + book.coverUrl);
    const bytes = Buffer.from(await image.arrayBuffer());
    assert.equal(
      (await fetch(host + book.coverUrl, { headers: { 'If-None-Match': image.headers.get('etag') } })).status,
      304,
    );
    console.log('PASS phân quyền, dashboard, danh mục, giá, ETag và bán chạy trống');
    const eventId = randomUUID();
    const cart = '/cart/' + id;
    await ok(user('/favorites/' + id, 'PUT'));
    assert((await ok(user('/favorite-ids'))).includes(id));
    assert((await ok(user('/favorites'))).some((p) => p.name === book.name && p.coverUrl === book.coverUrl));
    await ok(user(cart, 'POST', { quantity: book.stock + 1, eventId: randomUUID() }), 409);
    await ok(user(cart, 'POST', { quantity: 1, eventId, price: 1 }));
    assert.equal((await ok(user(cart, 'POST', { quantity: 1, eventId }))).subtotal, 59000);
    assert.equal((await ok(user(cart, 'PUT', { quantity: 3 }))).subtotal, 177000);
    assert.equal((await ok(user(cart, 'PUT', { quantity: 2 }))).subtotal, 118000);
    assert.equal((await ok(user(cart, 'DELETE'))).subtotal, 0);
    const code = 'QA' + Date.now();
    await ok(
      admin('/admin/coupons', 'POST', {
        code,
        kind: 'percent',
        value: 10,
        minimum: 100000,
        quota: 10,
        perUser: 1,
        start: new Date(Date.now() - 60000),
        end: new Date(Date.now() + 3600000),
        visible: true,
        books: [id],
      }),
    );
    await ok(user(cart, 'POST', { quantity: 2, eventId: randomUUID() }));
    const quote = await ok(user('/cart?coupon=' + code));
    assert.equal(quote.discount, 11800);
    assert.equal(quote.total, 106200 + quote.shippingFee);
    const request = {
      requestId: randomUUID(),
      quote: quote.quote,
      coupon: code,
      total: 1,
      price: 1,
      method: 'COD',
      delivery: {
        recipient: 'Kiểm thử nội bộ',
        phone: '0900000000',
        detail: 'Số 1',
        provinceCode: '01',
        wardCode: '00004',
      },
    };
    const order = await ok(user('/orders', 'POST', request));
    assert.equal(order.total, quote.total);
    assert.equal((await ok(user('/orders', 'POST', request))).id, order.id);
    assert.equal((await ok(user(path))).stock, book.stock - 2);
    assert.equal((await ok(user('/cart'))).items.length, 0);
    console.log(
      'PASS yêu thích, kiểm tra tồn, giỏ, coupon 10%, COD, chống lặp',
      order.total,
      quote.shippingFee,
    );
    const original = (await ok(admin('/admin/books?source=FAHASA&q=' + id))).rows.find((p) => p.id === id);
    const uploaded = await ok(
      admin('/admin/media', 'POST', {
        data: 'data:' + image.headers.get('content-type') + ';base64,' + bytes.toString('base64'),
      }),
    );
    await ok(
      admin('/admin/products/' + id, 'PUT', {
        ...original,
        price: book.listPrice,
        coverUrl: uploaded.url,
        featured: true,
      }),
    );
    assert.equal((await ok(user(path))).coverUrl, uploaded.url);
    assert.equal((await ok(user('/products?featured=1')))[0].id, id);
    const item = (await ok(user('/orders/' + order.id))).items[0];
    assert.equal(item.title, book.name);
    assert.equal(item.price, book.price);
    assert.equal(item.quantity, 2);
    await ok(admin('/admin/books', 'PATCH', { ids: [id], action: 'hide' }));
    await ok(user(path), 404);
    await ok(admin('/admin/books', 'PATCH', { ids: [id], action: 'show' }));
    await ok(user('/orders/' + order.id + '/cancel', 'POST', { reason: 'QA' }));
    assert.equal((await ok(user(path))).stock, book.stock);
    const rec = await ok(user('/recommendations/personalized'));
    assert(rec.items.length && rec.items.every((p) => p.sourceId?.startsWith('fahasa_')));
    assert(!rec.degraded);
    console.log('PASS thay giá và bìa, nổi bật, ẩn/hiện, giữ đơn giá cũ, hoàn kho và AI', rec.algorithm);
  } finally {
    server.close();
    if (cache?.isOpen) await cache.disconnect();
    await db.$disconnect();
  }
