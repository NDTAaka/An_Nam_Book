import test from 'node:test';
import assert from 'node:assert/strict';
import { discountPercent } from '../api/src/discounts.js';
import { validPrice, cover } from './books-source.mjs';
import { fixture } from '../api/prisma/fixture.js';
import { nextSession, searchKeyword } from '../api/src/events.js';
import { selectBooks } from '../api/src/selection.js';
import { dateRange, summarize } from '../api/src/metrics.js';
import { metrics, snapshot, referenceRanker } from './evaluation.mjs';
import { hashPassword, matches } from '../api/src/security.js';

test('Seed cố định, 10/200 sách, 100 hồ sơ và đúng 5.000 sự kiện', () => {
  const small = fixture({ full: false }),
    all = fixture();
  assert.equal(small.products.length, 10);
  assert.ok(small.categories.length >= 3);
  assert.deepEqual(all, fixture());
  assert.equal(new Set(all.products.map(p => p.id)).size, 200);
  assert.equal(all.users.length, 100);
  assert.equal(new Set(all.events.map(e => e.id)).size, 5000);
  const ids = new Map(all.events.map(e => [e.id, e]));
  for (const e of all.events.filter(e => e.type === 'click')) assert.equal(ids.get(e.impressionId).sessionId, e.sessionId);
  assert.equal(all.orders.length, all.events.filter(e => e.type === 'purchase').length);
});
test('10 → 4 → 2, nhấp lặp trên 3/20 thẻ', () => {
  const events = [];

  function add(type, sessionId, time, extra = {}) { events.push({ id: 'e' + events.length, type, sessionId, at: new Date(
        time), productId: 'S001', ...extra }); }
  for (let n = 0; n < 10; n++) {
    add('purchase', n, 1);
    add('view_product', n, 2);
    if (n < 4) add('add_to_cart', n, 3);
    if (n < 2) { add('purchase', n, 4);
      add('purchase', n, 5); }
  }
  for (let n = 0; n < 20; n++) add('impression', n, 7, { id: 'i' + n });
  for (const n of [0, 0, 1, 2, 2]) add('click', n, 8, { impressionId: 'i' + n });
  const r = summarize(events.reverse());
  assert.deepEqual([r.viewed, r.added, r.bought, r.conversion, r.impressions, r.clicked, r.ctr], [10, 4, 2, 0.2, 20, 3,
  0.15]);
});
test('Ngày Việt Nam, phiên qua nửa đêm và khoảng rỗng', () => {
  const range = dateRange('2026-11-20', '2026-11-21');
  assert.equal(range.gte.toISOString(), '2026-11-19T17:00:00.000Z');
  assert.equal(range.lt.toISOString(), '2026-11-21T17:00:00.000Z');
  const ev = ['view_product', 'add_to_cart', 'purchase'].map((type, i) => ({ id: '' + i, type, sessionId: 'night',
    at: new Date(Date.parse('2026-11-20T16:59:00Z') + i * 60000), productId: 'S001' }));
  assert.equal(summarize(ev).conversion, 1);
  assert.equal(summarize([]).ctr, 0);
  assert.throws(() => dateRange('2026-02-30', '2026-03-01'));
  const previous = { lastSeen: new Date(0), sessionId: 'old' };
  assert.equal(nextSession(previous, 1799999, () => 'new'), 'old');
  assert.equal(nextSession(previous, 1800000, () => 'new'), 'new');
});
test('Đọc cache vẫn loại mã trùng, sách ẩn, hết hàng và đã mua', () => {
  const p = fixture({ full: false }).products;
  p[0].visible = false;
  p[1].stock = 0;
  const ranks = p.map(({ id }) => ({ id, reason: 'x' }));
  const got = selectBooks([ranks[2], ranks[3], ranks[3]], ranks, p, new Set([p[2].id]));
  assert.deepEqual(got.map(x => x.id), p.slice(3, 8).map(x => x.id));
});
test('Hit@5 và NDCG@5 tại vị trí 3', () => assert.deepEqual(metrics(['a', 'b', 'c'], new Set(['c'])), { hr: 1, ndcg: 0.5 }));
test('Thống kê trước cutoff bỏ sự kiện tương lai, phổ biến đếm phiên riêng', () => {
  const data = fixture(),
    start = data.events[3500].at,
    end = data.events[4250].at;
  const before = snapshot(data, start, end);
  const purchase = data.events.find(e => e.type === 'purchase');
  data.events.push({ ...purchase, id: 'future', at: data.end });
  assert.deepEqual(snapshot(data, start, end), before);
  const e = data.events.find(e => e.type === 'purchase' && e.at < start && Date.parse(e.at) >= Date.parse(start) - 30 *
    86400000);
  data.events.push({ ...e, id: 'repeat' });
  const after = snapshot(data, start, end);
  assert.deepEqual(after.map(r => r.available), before.map(r => r.available));
});
test('Hai hồ sơ khác chủ đề dẫn đến hai danh sách khác nhau', () => {
  const d = fixture(),
    products = d.products.map(p => ({ ...p, category: d.categories.find(c => c.id === p.categoryId).name }));
  const rank = referenceRanker(products),
    weights = { view_product: 1 };
  const result = id => rank({ history: [{ id, type: 'view_product' }], available: products.filter(p => p.id !== id).map(p => p
      .id) }, weights);
  assert.equal(products.find(p => p.id === result('S001')[0]).categoryId, 'van-hoc');
  assert.equal(products.find(p => p.id === result('S002')[0]).categoryId, 'cong-nghe');
});
test('Đăng nhập kiểm tra hash có salt', async () => {
  const hash = await hashPassword('matkhau-thu');
  assert.notEqual(hash, await hashPassword('matkhau-thu'));
  assert.ok(await matches('matkhau-thu', hash));
  assert.equal(await matches('sai', hash), false);
});

test('Phân bổ ưu đãi theo sách đủ điều kiện, giữ đúng tổng theo đồng', async () => {
  const { allocateDiscount, lineRevenue } = await import('../api/src/discounts.js');
  assert.deepEqual(allocateDiscount([0, 100, 200], 35), [0, 12, 23]);
  assert.deepEqual(allocateDiscount([1, 1, 1], 1), [0, 1, 0]);
  assert.throws(() => allocateDiscount([0], 1));
  const items = [0, 50].map(lineDiscount => ({ price: 100, quantity: 1, lineDiscount }));
  assert.deepEqual(lineRevenue({ items, discount:50, shippingDiscount:0 }), [100,50]);
  for (const i of items) i.lineDiscount = null;
  assert.deepEqual(lineRevenue({ items, discount:50, shippingDiscount:0 }), [75,75]);
  assert.deepEqual(lineRevenue({ items, discount:50, shippingDiscount:50 }), [100,100]);
});

test('Chuẩn hóa từ khóa và bỏ thông tin nhạy cảm', () => {
  assert.equal(searchKeyword('  LỊCH   SỬ '), 'lịch sử');
  for(const term of ['OTP 1234','090.123.4567','a@example.org','１２３４５６','token bí mật','mật khẩu riêng'])
    assert.equal(searchKeyword(term), null);
});

test('Giá nguồn là số nguyên dương, giá bìa có thể trống', () => {
  assert(validPrice({price:59000,originalPrice:null}));
  assert(validPrice({price:59000,originalPrice:59000}));
  for (const price of [null,0,-1,1.5,'59000',NaN]) assert(!validPrice({price,originalPrice:null}));
  for (const originalPrice of [50000,0,undefined,69000.5]) assert(!validPrice({price:59000,originalPrice}));
});

test('Làm tròn phần trăm và ẩn giảm giá bằng không', () => {
  assert.equal(discountPercent(59000,69000),14);
  for(const pair of [[0,1],[59000,null],[1,1],[2,1],[99999,100000]]) assert.equal(discountPercent(...pair),null);
});

test('Từ chối đường dẫn ngoài covers và bìa khác mã', async () => {
  for(const coverPath of ['../books.csv','covers/../books.json','covers/fahasa_2.jpg','C:\\covers\\fahasa_1.png'])
    await assert.rejects(cover('.', {coverPath,sourceId:'fahasa_1'}), /Đường dẫn bìa/);
});

test('Ưu tiên nhãn đã rà soát và giữ nhóm chờ duyệt khi thiếu căn cứ', async () => {
  const { categoryFor } = await import('./books-categories.mjs');
  const weak = { name: 'Kỹ năng sống', score: 0.001 };
  const row = { sourceId: 'fahasa_12138', title: 'Kỹ Thuật Ghi Âm', author: '', description: '' };
  assert.equal(categoryFor(row, weak), 'Nghệ thuật');
  assert.equal(categoryFor({ ...row, sourceId: '', title: '' }, weak), 'Sách khác');
});
