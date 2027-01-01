import assert from 'node:assert/strict';
import { readFile, realpath } from 'node:fs/promises';
import { parseEnv } from 'node:util';
import { join } from 'node:path';
import { cover, checksum, normalize } from './books-source.mjs';

export async function verifyHttp() {
  const root = await realpath(process.env.BOOKS_DIR || 'Data/Fahasa');
  const source = JSON.parse(await readFile(join(root, 'books.json'), 'utf8'));
  const env = parseEnv(await readFile('.env', 'utf8'));
  const port = Number(process.env.DEV_WEB_PORT || env.DEV_WEB_PORT || 5173);
  const origin = 'http://127.0.0.1:' + port;
  const get = (path) =>
    fetch(origin + path, {
      headers: { 'Sec-GPC': '1', Accept: 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(20000),
    });
  const api = async (path) => {
    const response = await get('/api' + path);
    assert.equal(response.status, 200, path);
    return response.json();
  };
  const catalog = (query) => api('/products?paged=1&' + query);
  const expected = new Map(source.map((b) => [b.sourceId, b]));
  const seen = new Set(),
    errors = [],
    slugs = new Set(),
    counts = new Map();
  let images = 0,
    page = 1,
    total = 0;
  do {
    const result = await catalog('size=50&page=' + page);
    assert.equal(result.page, page);
    assert(result.rows.length <= 50);
    total = result.total;
    for (let i = 0; i < result.rows.length; i += 6) {
      await Promise.all(
        result.rows.slice(i, i + 6).map(async (b) => {
          try {
            assert(!/^S\d{3}$/.test(b.id) || b.sourceId !== b.id, 'Sách mẫu công khai');
            counts.set(b.categoryId, (counts.get(b.categoryId) || 0) + 1);
            const row = expected.get(b.sourceId);
            if (!row) return; // other, manually entered books
            assert(!seen.has(b.sourceId) && !slugs.has(b.slug) && b.slug, 'Trùng sách hoặc slug');
            slugs.add(b.slug);
            seen.add(b.sourceId);
            assert.equal(b.name, normalize(row.title));
            assert.equal(b.price, row.price);
            assert.equal(b.listPrice, row.originalPrice);
            assert.equal(
              b.discountPercent,
              row.originalPrice > row.price
                ? Math.round(((row.originalPrice - row.price) / row.originalPrice) * 100) || null
                : null,
            );
            assert.equal(b.coverUrl, '/api/books/' + b.id + '/cover');
            const response = await get(b.coverUrl);
            assert.equal(response.status, 200);
            assert.match(response.headers.get('content-type'), /^image\/(jpeg|png|webp)$/);
            const hash = checksum(await cover(root, row));
            assert.equal(checksum(Buffer.from(await response.arrayBuffer())), hash);
            assert.equal(response.headers.get('etag'), '"' + hash + '"');
            images++;
          } catch (e) {
            errors.push({ id: b.id, error: e.message });
          }
        }),
      );
    }
    console.log('HTTP', page, '·', images, 'bìa khớp nguồn');
  } while (page++ * 50 < total);
  if (errors.length) throw Object.assign(Error('Sai dữ liệu hoặc ảnh HTTP'), { errors });
  assert.equal(seen.size, expected.size);
  assert.equal(images, expected.size);
  const categories = await api('/categories');
  assert.equal(categories.length, counts.size);
  for (const c of categories) {
    assert.equal(c.count, counts.get(c.id), c.name);
    assert.equal((await catalog('size=1&category=' + encodeURIComponent(c.id))).total, c.count);
  }
  const deals = await catalog('discount=1&sort=asc');
  assert(deals.total >= source.filter((b) => b.originalPrice > b.price).length);
  for (const sort of ['asc', 'desc']) {
    const { rows } = await catalog('min=35000&max=90000&sort=' + sort);
    assert(
      rows.length &&
        rows.every(
          (b, i) =>
            b.price >= 35000 &&
            b.price <= 90000 &&
            (!i || (sort === 'asc' ? rows[i - 1].price <= b.price : rows[i - 1].price >= b.price)),
        ),
    );
  }
  const sample =
    source.find((r) => r.originalPrice > r.price && /[đĐáàảạãâăêôơưếệ]/.test(r.title)) ?? source[0];
  const query = sample.title.normalize('NFD').replace(/\p{M}/gu, '').replace(/[đĐ]/g, 'd').toUpperCase();
  const book = (await api('/search?q=' + encodeURIComponent(query))).books.find(
    (b) => b.sourceId === sample.sourceId,
  );
  assert(book && expected.has(book.sourceId));
  const detail = await api('/products/' + book.id);
  const raw = expected.get(book.sourceId);
  assert.equal(detail.description, raw.description);
  assert.equal(detail.publisher.name, normalize(raw.publisher));
  assert.equal(detail.supplier.name, normalize(raw.supplier));
  assert.equal(
    (
      await catalog(
        'q=' +
          encodeURIComponent(detail.name) +
          '&author=' +
          encodeURIComponent(detail.author) +
          '&publisher=' +
          encodeURIComponent(detail.publisher.name),
      )
    ).rows.some((b) => b.id === book.id),
    true,
  );
  const rec = await api('/recommendations/similar/' + book.id);
  assert(rec.items.length && rec.items.every((b) => b.id !== book.id && seen.has(b.sourceId)));
  assert.equal(rec.algorithm, 'tfidf');
  assert.equal((await get('/api/admin/books')).status, 401);
  for (const path of [
    '/Data/Fahasa/books.json',
    '/Data/Fahasa/books.csv',
    '/.env',
    '/@fs/app/Data/Fahasa/books.json',
  ])
    assert([403, 404].includes((await get(path)).status), path);
  console.log(
    JSON.stringify({
      origin,
      total,
      images,
      errors: errors.length,
      categories: categories.length,
      discounted: deals.total,
      related: rec.items.length,
      algorithm: rec.algorithm,
    }),
  );
}
