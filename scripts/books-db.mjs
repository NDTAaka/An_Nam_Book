import assert from 'node:assert/strict';
import { authors, checksum, cover, inspect, normalize, signature, validate } from './books-source.mjs';

const [mode, database] = process.argv.slice(2);
const url = new URL(process.env.DATABASE_URL);
assert.equal(url.hostname, 'db');
assert.equal(url.pathname, '/bookstore');
assert(['preview', 'import', 'verify'].includes(mode));
assert(database === 'bookstore' || /^book_qa_\d+$/.test(database));
url.pathname = '/' + database;
process.env.DATABASE_URL = url.href;
const { db, cache } = await import('../api/prisma/store.js');
const { slug } = await import('../api/src/catalog.js');
const { invalidate } = await import('../api/src/operations.js');
const { ai } = await import('../api/src/research.js');
const { rebuild, neighbors } = await import('../api/src/book-index.js');
const source = 'FAHASA',
  root = '/input',
  size = 25;
const logError = (sourceId, e) =>
  console.log('BOOK_ERROR ' + JSON.stringify({ sourceId, message: e.code || e.message.slice(0, 240) }));

async function classify(data) {
  const { results, categories } = await ai(
    'classify',
    data.map(({ row }) => ({ title: row.title, description: row.description })),
    90000,
  );
  assert.equal(results.length, data.length);
  for (const [i, item] of data.entries()) {
    const prediction = results[i];
    assert(categories.includes(prediction.name) || prediction.name === 'Chưa phân loại');
    item.category = prediction.name;
    item.score = prediction.score;
  }
  return categories;
}
async function save(tx, item) {
  const { row, meta, hash, category, score, bytes } = item;
  const key = { source_sourceId: { source, sourceId: row.sourceId } };
  const existing = await tx.product.findUnique({
    where: key,
    select: {
      id: true,
      origin: { select: { checksum: true } },
      images: { select: { sha256: true }, where: { isPrimary: true } },
    },
  });
  if (existing) {
    if (existing.origin?.checksum !== hash || existing.images[0]?.sha256 !== meta.sha256)
      throw Error('Dữ liệu nguồn khác bản đã lưu. Cần kiểm tra thủ công trước khi cập nhật.');
    return false;
  }
  const id = row.sourceId;
  const credit = authors(row.author);
  await tx.author.createMany({ data: credit.map((name) => ({ name })), skipDuplicates: true });
  const name = normalize(row.title);
  const categoryName = normalize(category);
  const supplier = normalize(row.supplier),
    publisher = normalize(row.publisher);
  await tx.product.upsert({
    where: key,
    update: {},
    create: {
      id,
      source,
      sourceId: id,
      name,
      slug: slug(name) + '-' + id.replace('_', '-'),
      description: row.description,
      author: credit.join('; '),
      authors: { connect: credit.map((name) => ({ name })) },
      publisher: { connectOrCreate: { where: { name: publisher }, create: { name: publisher } } },
      supplier: { connectOrCreate: { where: { name: supplier }, create: { name: supplier } } },
      category: { connect: { name: categoryName } },
      categoryInferred: true,
      publication: 'DRAFT',
      visible: false,
      price: null,
      stock: null,
      origin: {
        create: { checksum: hash, payload: { ...row, suggestedCategory: categoryName, similarity: score } },
      },
      coverUrl: '/api/books/' + id + '/cover',
      images: { create: { ...meta, imageData: bytes } },
    },
    select: { id: true },
  });
  return true;
}
async function write(data, categories) {
  const names = [...new Set([...categories, ...data.map((d) => d.category)])];
  let inserted = 0;
  for (let i = 0; i < data.length; i += size) {
    const batch = data.slice(i, i + size);
    let current;
    try {
      for (const item of batch) {
        current = item.row.sourceId;
        item.bytes = await cover(root, item.row);
        assert.equal(checksum(item.bytes), item.meta.sha256, 'Bìa đã đổi sau khi kiểm tra');
      }
      inserted += await db.$transaction(
        async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(810041)`;
          if (!i) {
            for (const name of names)
              await tx.category.upsert({
                where: { name },
                create: { id: 'cat-' + slug(name), name },
                update: {},
              });
          }
          let n = 0;
          for (const item of batch) {
            current = item.row.sourceId;
            if (await save(tx, item)) n++;
          }
          return n;
        },
        { timeout: 120000, maxWait: 30000 },
      );
    } catch (e) {
      logError(current, e);
      throw Error('Đã rollback lô bắt đầu tại dòng ' + (i + 1) + '. Sửa lỗi rồi chạy lại.');
    } finally {
      for (const item of batch) delete item.bytes;
    }
    console.log('Đã xử lý ' + (i + batch.length) + '/' + data.length + ' · Thêm mới ' + inserted);
  }
  if (inserted)
    await db.audit.create({
      data: { actor: 'CLI local', action: 'Nhập sách FAHASA', target: String(inserted) },
    });
}
async function verify(data) {
  const expected = new Map(data?.map((x) => [x.row.sourceId, x]) || []);
  const books = await db.product.findMany({
    where: { source },
    orderBy: { id: 'asc' },
    select: {
      id: true,
      sourceId: true,
      name: true,
      slug: true,
      description: true,
      author: true,
      publication: true,
      stock: true,
      price: true,
      isbn: true,
      cost: true,
      listPrice: true,
      deletedAt: true,
      details: true,
      categoryInferred: true,
      origin: true,
      authors: { select: { name: true } },
      publisher: { select: { name: true } },
      supplier: { select: { name: true } },
      category: { select: { name: true } },
    },
  });
  assert.equal(books.length, 1000, 'Cần 1.000 sách FAHASA');
  const titles = new Set(),
    digests = new Set(),
    credits = new Set(),
    publishers = new Set(),
    suppliers = new Set(),
    categories = {};
  let bytes = 0,
    failed = 0,
    edited = 0;
  for (let i = 0; i < books.length; i += 10) {
    const batch = books.slice(i, i + 10);
    const images = await db.productImage.findMany({
      where: { productId: { in: batch.map((b) => b.id) }, isPrimary: true },
    });
    await Promise.all(
      batch.map(async (b) => {
        try {
          const raw = b.origin.payload,
            item = expected.get(b.sourceId);
          assert.equal(raw.sourceId, b.sourceId);
          assert.equal(b.origin.checksum, signature(raw));
          assert(b.slug && b.name && b.description && b.authors.length && b.publisher && b.supplier);
          const bookTitle = normalize(raw.title).toLowerCase();
          assert(!titles.has(bookTitle));
          titles.add(bookTitle);
          if (
            b.name !== normalize(raw.title) ||
            b.description !== raw.description ||
            b.author !== authors(raw.author).join('; ') ||
            b.publisher.name !== normalize(raw.publisher) ||
            b.supplier.name !== normalize(raw.supplier)
          )
            edited++;
          const image = images.find((r) => r.productId === b.id);
          assert(image, 'Thiếu bìa chính');
          const meta = await inspect(Buffer.from(image.imageData));
          for (const [key, value] of Object.entries(meta)) assert.equal(image[key], value, key);
          assert(!digests.has(image.sha256));
          digests.add(image.sha256);
          if (data) {
            assert(item);
            assert.equal(item.hash, b.origin.checksum);
            assert.equal(item.meta.sha256, image.sha256);
          }
          bytes += meta.fileSize;
          for (const a of b.authors) credits.add(a.name);
          publishers.add(b.publisher.name);
          suppliers.add(b.supplier.name);
          categories[b.category.name] = (categories[b.category.name] || 0) + 1;
        } catch (e) {
          failed++;
          logError(b.id, e);
        }
      }),
    );
    if ((i + 10) % 200 === 0) console.log('Đã đọc lại ' + (i + 10) + ' bìa');
  }
  assert.equal(failed, 0, 'Có bản ghi sai');
  assert.equal(digests.size, 1000);
  const index = await rebuild(false);
  assert(index?.books > 0 && index.features > 0);
  const sample = books.find((b) => !b.deletedAt);
  const similar = sample ? await neighbors({ book: sample.id }, false) : [];
  if (sample && index.books > 1) assert(similar.length && similar.every((r) => r.id !== sample.id));
  const [stats] =
    await db.$queryRaw`SELECT pg_database_size(current_database())::float8 AS bytes,(SELECT count(*)::int FROM "Product" WHERE source='DEMO') AS demo`;
  const result = {
    database,
    dbBytes: stats.bytes,
    demo: stats.demo,
    books: books.length,
    covers: digests.size,
    bytes,
    edited,
    authors: credits.size,
    publishers: publishers.size,
    suppliers: suppliers.size,
    draft: books.filter((b) => b.publication === 'DRAFT').length,
    pendingReview: books.filter((b) => b.categoryInferred).length,
    missing: Object.fromEntries(
      ['price', 'listPrice', 'stock', 'cost', 'isbn', 'pages'].map((k) => [
        k,
        books.filter((b) => (k === 'pages' ? b.details?.pages : b[k]) == null).length,
      ]),
    ),
    categories,
    index,
    similar: similar.length,
  };
  console.log(JSON.stringify(result));
  if (mode === 'import') {
    const id = 'validated-fahasa-' + checksum([...digests].sort().join(''));
    await db.researchRun.upsert({
      where: { id },
      create: { id, kind: 'catalog', status: 'done', config: { source }, result, finishedAt: new Date() },
      update: {},
    });
  }
}
try {
  const data = process.argv.includes('--source') ? await validate(root) : null;
  if (mode === 'verify') await verify(data);
  else {
    const categories = await classify(data);
    const stored = await db.product.findMany({
      where: { source },
      select: {
        sourceId: true,
        origin: { select: { checksum: true } },
        images: { where: { isPrimary: true }, select: { sha256: true } },
      },
    });
    const incoming = new Map(data.map((item) => [item.row.sourceId, item]));
    const changed = stored.filter((row) => {
      const item = incoming.get(row.sourceId);
      return !item || item.hash !== row.origin?.checksum || item.meta.sha256 !== row.images[0]?.sha256;
    });
    for (const row of changed) logError(row.sourceId, Error('Bản gốc hoặc bìa trong CSDL không khớp nguồn.'));
    assert.equal(changed.length, 0, 'Kiểm tra khác biệt nguồn trước khi nhập.');
    const existing = stored.length;
    const conflicts = await db.product.count({
      where: { source: { not: source }, id: { in: data.map((d) => d.row.sourceId) } },
    });
    console.log(
      JSON.stringify({
        database,
        existing,
        toInsert: data.length - existing,
        conflicts,
        topics: categories.length,
        mode,
      }),
    );
    assert.equal(conflicts, 0);
    if (mode === 'import') {
      try {
        await write(data, categories);
      } finally {
        if (cache) {
          const connected = await Promise.race([
            cache
              .connect()
              .then(() => true)
              .catch(() => false),
            new Promise((done) => setTimeout(() => done(false), 3000).unref()),
          ]);
          if (connected) await invalidate(true);
          else console.warn('Redis chưa sẵn sàng. Hãy làm mới cache sau khi kết nối lại.');
        }
      }
      await verify(data);
    }
  }
} catch (e) {
  console.error(e.code || e.message);
  for (const row of e.errors || []) console.log('BOOK_ERROR ' + JSON.stringify(row));
  process.exitCode = 1;
} finally {
  if (cache?.isOpen) await cache.disconnect();
  await db.$disconnect();
}
