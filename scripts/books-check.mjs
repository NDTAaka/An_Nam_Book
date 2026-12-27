// Chỉ chạy trên bản phục hồi riêng có tên book_qa_<timestamp>.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { client } from './http-client.mjs';
const url = new URL(process.env.DATABASE_URL);
assert.equal(url.hostname, 'db');
assert(/^\/book_qa_\d+$/.test(url.pathname));
const { db } = await import('../api/prisma/store.js');
const { app } = await import('../api/src/app.js');
const [info] = await db.$queryRaw`SELECT current_database() AS name`;
assert.equal('/' + info.name, url.pathname);
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const host = 'http://127.0.0.1:' + server.address().port;
async function ok(promise, status = 200) {
  const r = await promise;
  assert.equal(r.status, status, r.data?.error || String(r.status));
  return r.data;
}
try {
  const a = client(host + '/api'),
    c = client(host + '/api');
  for (const [who, email] of [
    [a, 'admin@demo.test'],
    [c, 'ban1@demo.test'],
  ])
    await ok(who('/login', 'POST', { email, password: process.env.DEMO_PASSWORD }));
  await ok(c('/admin/books'), 403);
  await ok(c('/admin/books/business', 'PATCH', { rows: [] }), 403);
  const path = '/admin/books?source=FAHASA';
  const q = await ok(a(path + '&status=draft&missing=details'));
  assert(q.canHideDemo && q.total > 900);
  assert.equal(q.rows.length, 20);
  const book = q.rows[0],
    id = book.id;
  assert(!JSON.stringify(q).includes('imageData'));
  assert.equal((await fetch(host + book.coverUrl)).status, 404);
  await ok(c('/products/' + id), 404);
  await ok(c('/cart/' + id, 'POST', { quantity: 1, eventId: randomUUID() }), 409);
  await ok(a('/admin/books', 'PATCH', { action: 'show', ids: [id] }), 409);
  const similar = await ok(a('/admin/books/' + id + '/similar'));
  assert(similar.length > 0 && similar[0].score > 0);
  console.log('PASS quyền, bản nháp, bộ lọc thiếu, phân trang, AI nội bộ');
  const rows = [book, ...similar.slice(0, 2)].map((p) => ({ id: p.id, price: 99000, stock: 6 }));
  const batch = (rows) => a('/admin/books/business', 'PATCH', { rows });
  await ok(batch([rows[0], { ...rows[1], listPrice: 1 }]), 400);
  assert.equal((await db.product.findUnique({ where: { id } })).price, null);
  await ok(batch([rows[0], rows[0]]), 400);
  await ok(batch(rows));
  await ok(a('/admin/books', 'PATCH', { action: 'show', ids: [id] }), 409);
  for (const row of rows) {
    const b = (await ok(a(path + '&q=' + row.id))).rows.find((b) => b.id === row.id);
    await ok(
      a('/admin/products/' + b.id, 'PUT', {
        ...b,
        confirmCategory: true,
        visible: true,
        isNew: true,
        originalStock: b.stock,
      }),
    );
  }
  const pub = await ok(c('/products/' + id));
  for (const key of ['source', 'sourceUrl', 'cost', 'imageData', 'origin', 'categoryInferred', 'sourceId'])
    assert(!(key in pub));
  assert.equal(pub.price, 99000);
  const cover = await fetch(host + book.coverUrl);
  assert.equal(cover.status, 200);
  assert.match(cover.headers.get('content-type'), /^image\/(jpeg|png)/);
  const bytes = await cover.arrayBuffer();
  assert(bytes.byteLength > 0);
  assert.equal(
    (await fetch(host + book.coverUrl, { headers: { 'If-None-Match': cover.headers.get('etag') } })).status,
    304,
  );
  const results = await ok(c('/products?paged=1&q=' + encodeURIComponent(book.name)));
  assert(results.rows.some((r) => r.id === book.id));
  const related = await ok(c('/recommendations/similar/' + id));
  assert(related.items.some((b) => b.id === similar[0].id && !('score' in b)));
  console.log('PASS rollback lô, sửa giá và kho, duyệt, tìm kiếm, ảnh, ETag, sách tương tự');
  const original = await db.order.count();
  await ok(a('/admin/books/hide-demo', 'POST', { confirm: true }));
  assert.equal(await db.order.count(), original);
  assert.equal(await db.product.count({ where: { source: 'DEMO', visible: true } }), 0);
  await ok(c('/favorites/' + id, 'PUT'));
  assert((await ok(c('/favorites'))).some((b) => b.id === id));
  const cart = await ok(c('/cart/' + id, 'POST', { quantity: 1, eventId: randomUUID() }));
  const order = await ok(
    c('/orders', 'POST', {
      method: 'COD',
      requestId: randomUUID(),
      quote: cart.quote,
      delivery: {
        recipient: 'Kiểm thử QA',
        phone: '0900000000',
        detail: 'Số 1',
        provinceCode: '01',
        wardCode: '00004',
      },
    }),
  );
  assert(
    (await ok(c('/orders/' + order.id))).items.some(
      (i) => i.productId === id && i.coverUrl === book.coverUrl,
    ),
  );
  await ok(c('/orders/' + order.id + '/cancel', 'POST', { reason: 'Kiểm thử QA' }));
  assert.equal((await ok(c('/products/' + id))).stock, 6);
  await ok(a('/admin/books', 'PATCH', { ids: [id], action: 'hide' }));
  const historical = (await ok(c('/orders/' + order.id))).items.find((i) => i.productId === id);
  assert.equal(historical.title, book.name);
  assert.equal(historical.price, 99000);
  assert.equal(historical.coverUrl, null);
  assert.equal((await fetch(host + book.coverUrl)).status, 404);
  await ok(a('/admin/books', 'PATCH', { ids: [id], action: 'show' }));
  console.log('PASS ẩn demo giữ đơn cũ, yêu thích, giỏ, COD, Đơn mua, hoàn kho và lịch sử sau khi ẩn');
} finally {
  server.close();
  await db.$disconnect();
}
