// Kiểm tra chỉ đọc trên website Compose sau khi khởi động lại.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import sharp from 'sharp';

const env = parseEnv(readFileSync('.env', 'utf8'));
const origin = 'http://127.0.0.1:'+Number(process.env.DEV_WEB_PORT||env.DEV_WEB_PORT||5173);
const headers = { 'Sec-GPC': '1', 'X-An-Nam-Request': '1' };
const get = (path, extra = {}) => fetch(origin + path, { headers: { ...headers, ...extra } });
const json = async (path, extra) => {
  const response = await get('/api' + path, extra);
  assert.equal(response.status, 200, path);
  return response.json();
};
const login = await fetch(origin + '/api/login', {
  method: 'POST',
  headers: { ...headers, 'Content-Type': 'application/json' },
  body: JSON.stringify({
    email: process.env.QA_ADMIN_EMAIL || 'admin@demo.test',
    password: process.env.QA_ADMIN_PASSWORD || env.DEMO_PASSWORD,
  }),
});
assert.equal(login.status, 200, 'Cần tài khoản Admin thử nghiệm cục bộ');
const admin = {
  cookie: login.headers
    .getSetCookie()
    .map((s) => s.split(';')[0])
    .join('; '),
};
try {
  const filter = '/admin/books?source=FAHASA&status=visible';
  const first = await json(filter, admin);
  assert.equal(first.rows.length, 20);
  assert(first.canHideDemo);
  const sample = first.rows[0];
  assert(sample.importInfo?.originalAuthor);
  const next = await json(filter + '&page=2', admin);
  assert(!next.rows.some((r) => first.rows.some((b) => b.id === r.id)));
  assert(!JSON.stringify(first).includes('imageData'));
  const binary = await get(sample.coverUrl, admin);
  assert.equal(binary.status, 200);
  const info = await sharp(Buffer.from(await binary.arrayBuffer())).metadata();
  assert.equal(info.width, 600);
  assert.equal((await get(sample.coverUrl)).status, 200);
  assert.equal((await get('/api/products/' + sample.id)).status, 200);
  const similar = await json('/admin/books/' + sample.id + '/similar', admin);
  assert(similar.length > 0 && similar.every((r) => r.score > 0));
  const publicPage = await json('/products?paged=1');
  assert.equal(publicPage.size, 20);
  assert(
    publicPage.rows.every(
      (b) => !['source', 'cost', 'origin', 'sourceUrl', 'imageData'].some((k) => k in b),
    ),
  );
  const found = await json('/search?q=' + encodeURIComponent(sample.name));
  assert(found.books.some((r) => r.id === sample.id));
  for (const path of [
    '/data/fahasa/books.json',
    '/Data/fahasa/books.csv',
    '/@fs/app/Data/fahasa/books.json',
  ]) {
    const r = await get(path, { Accept: 'application/json' });
    assert([403, 404].includes(r.status), 'Cần chặn ' + path + ' · ' + r.status);
  }
  console.log(
    'PASS phiên Admin, 2 trang, bìa, AI và giới hạn truy cập ·',
    first.total,
    'sách FAHASA ·',
    publicPage.total,
    'sách công khai',
  );
} finally {
  await fetch(origin + '/api/logout', { method: 'POST', headers: { ...headers, ...admin } });
}
