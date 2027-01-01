import assert from 'node:assert/strict';
import { gzipSync, gunzipSync } from 'node:zlib';
import { readFile } from 'node:fs/promises';
import {
  authors,
  checksum,
  columns,
  cover,
  inspect,
  normalize,
  signature,
  validate,
} from './books-source.mjs';
import { categoryFor, reviewed } from './books-categories.mjs';

const [mode, database, stamp] = process.argv.slice(2);
const url = new URL(process.env.DATABASE_URL);
assert.equal(url.hostname, 'db');
assert.equal(url.pathname, '/bookstore');
assert(['preview', 'import', 'verify', 'rollback'].includes(mode));
assert(database === 'bookstore' || /^book_qa_\d+$/.test(database));
url.pathname = '/' + database;
process.env.DATABASE_URL = url.href;
const { db, cache } = await import('../api/prisma/store.js');
const { slug } = await import('../api/src/catalog.js');
const { invalidate, movement, version } = await import('../api/src/operations.js');
const { ai } = await import('../api/src/research.js');
const { rebuild, neighbors } = await import('../api/src/book-index.js');
const { demoOpeningStock } = JSON.parse(await readFile(new URL('./books-local.json', import.meta.url)));
assert(Number.isInteger(demoOpeningStock) && demoOpeningStock >= 0 && demoOpeningStock <= 1000000);
const source = 'FAHASA',
  root = '/input',
  size = 50;
const operator = { name: 'CLI local', id: 'books-' + stamp };
const logError = (sourceId, e) =>
  console.log('BOOK_ERROR ' + JSON.stringify({ sourceId, message: e.message.slice(0, 240) }));
const transaction = (run) =>
  db.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(810041)`;
      return run(tx);
    },
    { isolationLevel: 'Serializable', timeout: 300000, maxWait: 30000 },
  );

async function stats(tx) {
  const [counts] = await tx.$queryRaw`SELECT current_database() AS database,
    (SELECT count(*)::int FROM "Product") products,
    (SELECT count(*)::int FROM "Product" WHERE visible) published,
    (SELECT count(*)::int FROM "User") users, (SELECT count(*)::int FROM "CartItem") cart,
    (SELECT count(*)::int FROM "Favorite") favorites, (SELECT count(*)::int FROM "Event") events,
    (SELECT count(*)::int FROM "Order") orders, (SELECT count(*)::int FROM "OrderItem") lines,
    (SELECT count(*)::int FROM "Payment") payments,
    (SELECT md5(string_agg(md5(to_jsonb(o)::text),'' ORDER BY id)) FROM "Order" o) AS "orderHash",
    (SELECT md5(string_agg(md5(to_jsonb(i)::text),'' ORDER BY "orderId","productId")) FROM "OrderItem" i) AS "lineHash",
    (SELECT count(*)::int FROM "OrderItem" i LEFT JOIN "Product" p ON p.id=i."productId" WHERE p.id IS NULL) AS orphaned`;
  assert.equal(counts.database, database);
  assert.equal(counts.orphaned, 0);
  return counts;
}
async function classify(data) {
  const { results } = await ai(
    'classify',
    data.map(({ row }) => ({ title: row.title, description: row.description })),
    90000,
  );
  assert.equal(results.length, data.length);
  for (const [i, item] of data.entries()) {
    item.category = categoryFor(item.row, results[i]);
    item.prediction = results[i];
  }
}
const titleKey = (s) =>
  normalize(s)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');
const sourceFields = columns.slice(0, 10);
async function plan(tx, data) {
  const stored = await tx.product.findMany({
    select: {
      id: true,
      name: true,
      source: true,
      sourceId: true,
      slug: true,
      stock: true,
      price: true,
      listPrice: true,
      categoryId: true,
      category: { select: { name: true } },
      categoryInferred: true,
      publication: true,
      visible: true,
      deletedAt: true,
      coverUrl: true,
      updatedAt: true,
      origin: { select: { checksum: true, payload: true } },
    },
  });
  const hashes = await tx.$queryRaw`SELECT "productId",sha256,encode(sha256("imageData"),'hex') AS actual
    FROM "ProductImage" WHERE "isPrimary"`;
  const images = new Map(hashes.map((i) => [i.productId, i]));
  const existing = new Map(stored.filter((b) => b.source === source).map((b) => [b.sourceId, b]));
  const ids = new Set(stored.map((b) => b.id));
  const legacy = new Map(stored.filter((b) => b.source !== source).map((b) => [titleKey(b.name), b.id]));
  const reserved = new Set(stored.map((b) => b.slug));
  const inputs = new Set(data.map((i) => i.row.sourceId));
  const unexpected = [...existing.keys()].filter((k) => !inputs.has(k));
  const changed = [],
    conflicts = [];
  for (const id of unexpected) conflicts.push([id, 'Không còn trong nguồn']);
  for (const item of data) {
    const { row, hash, meta } = item;
    const id = row.sourceId,
      book = existing.get(id);
    const duplicate = legacy.get(titleKey(row.title));
    if (duplicate) conflicts.push([id, 'Trùng tên sách cũ ' + duplicate]);
    if (!book) {
      item.slug = slug(row.title) + '-' + id.replace('_', '-');
      if (ids.has(id) || reserved.has(item.slug)) conflicts.push([id, 'Trùng mã hoặc slug']);
      changed.push(item);
      continue;
    }
    const prior = book.origin?.payload,
      image = images.get(book.id);
    const oldFormat = prior && !Object.hasOwn(prior, 'price');
    if (
      !prior ||
      book.origin.checksum !== signature(prior, oldFormat ? sourceFields : columns) ||
      sourceFields.some((k) => String(prior[k]) !== String(row[k])) ||
      image?.sha256 !== meta.sha256 ||
      image.actual !== meta.sha256
    ) {
      conflicts.push([id, 'Bản gốc hoặc ảnh khác nguồn, cần đối chiếu thủ công']);
      continue;
    }
    if (
      book.deletedAt ||
      book.publication === 'HIDDEN' ||
      book.coverUrl !== '/api/books/' + book.id + '/cover'
    ) {
      conflicts.push([id, 'Sách đã ẩn, xóa mềm hoặc thay bìa, cần kiểm tra']);
      continue;
    }
    if (
      [
        ['price', 'price'],
        ['listPrice', 'originalPrice'],
      ].some(
        ([k, field]) =>
          book[k] !== row[field] && book[k] !== (prior.rolledBack ? null : (prior[field] ?? null)),
      )
    ) {
      conflicts.push([id, 'Giá quản trị đã sửa khác với nguồn']);
      continue;
    }
    item.book = book;
    item.first = oldFormat || prior.rolledBack === true;
    // Never replace a category subsequently chosen by an administrator.
    item.reclassify =
      reviewed.has(id) &&
      prior.assignedCategory === book.category.name &&
      item.category !== book.category.name;
    if (item.first || book.origin.checksum !== hash || item.reclassify) changed.push(item);
  }
  for (const [id, message] of conflicts) logError(id, Error(message));
  const demos = stored.filter((b) => b.source === 'DEMO' && b.visible);
  const created = changed.filter((d) => !d.book).length;
  const summary = {
    database,
    mode,
    existing: existing.size,
    created,
    updated: changed.length - created,
    unchanged: data.length - changed.length,
    hideDemo: demos.length,
    conflicts: conflicts.length,
  };
  console.log(JSON.stringify(summary));
  assert.equal(conflicts.length, 0, 'Có xung đột, không nhập bất kỳ dòng nào');
  return { changed, demos, summary };
}
async function save(tx, item, categoryId) {
  const { row, book, hash, meta, first, category, prediction } = item;
  const id = book?.id || row.sourceId;
  const payload = {
    ...row,
    suggestedCategory: prediction.name,
    similarity: prediction.score,
    assignedCategory: book && !first && !item.reclassify ? book.origin.payload.assignedCategory : category,
  };
  const origin = { checksum: hash, payload };
  const data =
    first || book?.origin.checksum !== hash ? { price: row.price, listPrice: row.originalPrice } : {};
  if (item.reclassify) data.categoryId = categoryId;
  if (!book || first) {
    // A previously recorded quantity (including zero) always wins.
    Object.assign(data, { stock: book?.stock ?? demoOpeningStock });
    if (!book || book.categoryInferred) Object.assign(data, { categoryId, categoryInferred: false });
    if (!book || book.publication === 'DRAFT')
      Object.assign(data, { visible: true, publication: 'PUBLISHED' });
  }
  if (book) {
    await tx.product.update({ where: { id }, data });
    await tx.productOrigin.update({ where: { productId: id }, data: origin });
  } else {
    const bytes = await cover(root, row);
    assert.equal(checksum(bytes), meta.sha256, 'Ảnh đã đổi sau khi kiểm tra');
    const names = authors(row.author);
    await tx.author.createMany({ data: names.map((name) => ({ name })), skipDuplicates: true });
    const connect = (name) => ({ connectOrCreate: { where: { name }, create: { name } } });
    const { categoryId: assigned, ...fields } = data;
    await tx.product.create({
      data: {
        ...fields,
        id,
        source,
        sourceId: row.sourceId,
        name: normalize(row.title),
        slug: item.slug,
        category: { connect: { id: assigned } },
        description: row.description,
        author: names.join('; '),
        authors: { connect: names.map((name) => ({ name })) },
        publisher: connect(normalize(row.publisher)),
        supplier: connect(normalize(row.supplier)),
        origin: { create: origin },
        coverUrl: '/api/books/' + id + '/cover',
        images: { create: { ...meta, imageData: bytes } },
      },
    });
  }
  if (book?.stock == null && data.stock > 0)
    await movement(tx, operator, id, 0, data.stock, 'adjust', 'Tồn đầu kỳ thử nghiệm local');
  return {
    id,
    before: book ? Object.fromEntries(['updatedAt', ...Object.keys(data)].map((k) => [k, book[k]])) : null,
    origin: book?.origin,
    afterHash: hash,
  };
}

async function write(tx, data, before) {
  const { changed, demos, summary } = await plan(tx, data);
  if (!changed.length && !demos.length) return;
  const snapshot = [],
    categories = new Map();
  for (const name of new Set(changed.map((i) => i.category))) {
    const group =
      (await tx.category.findFirst({ where: { name: { equals: name, mode: 'insensitive' } } })) ??
      (await tx.category.create({ data: { id: 'cat-' + slug(name), name } }));
    assert(group.visible, 'Danh mục đã bị ẩn: ' + name);
    categories.set(name, group.id);
  }
  for (let i = 0; i < changed.length; i += size) {
    for (const item of changed.slice(i, i + size)) {
      try {
        snapshot.push(await save(tx, item, categories.get(item.category)));
      } catch (e) {
        logError(item.row.sourceId, e);
        throw e;
      }
    }
    console.log('Đã xử lý', snapshot.length, '/', changed.length);
  }
  // Switch the storefront only after every reference and price has been reconciled.
  assert.equal(
    await tx.product.count({ where: { source, visible: true, price: { gt: 0 } } }),
    data.length,
    'Có sách đang bị ẩn, cần quản trị kiểm tra trạng thái trước khi chuyển kho',
  );
  if (demos.length) {
    await tx.product.updateMany({
      where: { id: { in: demos.map((b) => b.id) }, source: 'DEMO' },
      data: { visible: false },
    });
    for (const b of demos)
      snapshot.push({
        id: b.id,
        before: { visible: true, publication: b.publication, updatedAt: b.updatedAt },
      });
  }
  const versions = await tx.product.findMany({
    where: { id: { in: snapshot.map((b) => b.id) } },
    select: { id: true, updatedAt: true },
  });
  const byId = new Map(versions.map((b) => [b.id, b.updatedAt]));
  for (const b of snapshot) b.after = byId.get(b.id);
  const after = await stats(tx);
  for (const key of Object.keys(before))
    if (!['products', 'published'].includes(key)) assert.equal(after[key], before[key], key);
  await tx.researchRun.create({
    data: {
      id: operator.id,
      kind: 'books-import',
      status: 'done',
      finishedAt: new Date(),
      config: { source, demoOpeningStock },
      result: { before, after, summary },
      artifact: gzipSync(JSON.stringify(snapshot)),
    },
  });
  await tx.audit.create({ data: { actor: 'CLI local', action: 'Nhập sách FAHASA', target: operator.id } });
  console.log(JSON.stringify({ run: operator.id, after }));
}
async function rollback(tx) {
  const run = await tx.researchRun.findFirst({
    where: { kind: 'books-import', status: 'done' },
    orderBy: { createdAt: 'desc' },
  });
  assert(run?.artifact, 'Không có lần nhập cần khôi phục');
  const snapshot = JSON.parse(gunzipSync(run.artifact));
  const ids = snapshot.map((b) => b.id);
  // sync_book_visibility assigns a new timestamp on every update, including a rollback.
  // Only accept that new version if the intervening import started at our exact version.
  const restored = new Map(run.result.restoredVersions ?? []);
  const rows = await tx.$queryRaw`SELECT p.id,p.stock,p."updatedAt",o.checksum FROM "Product" p
    LEFT JOIN "ProductOrigin" o ON o."productId"=p.id WHERE p.id=ANY(${ids}::text[]) ORDER BY p.id FOR UPDATE OF p`;
  const byId = new Map(rows.map((r) => [r.id, r]));
  for (const b of snapshot) {
    const current = byId.get(b.id);
    const revision = restored.get(b.id);
    const expected = revision?.before === b.after ? revision.after : b.after;
    assert(
      current?.updatedAt.toISOString() === expected && (!b.afterHash || current.checksum === b.afterHash),
      'Sách đã thay đổi sau nhập, dừng khôi phục: ' + b.id,
    );
  }
  for (const b of snapshot) {
    // Retain new rows as unpublished drafts so later references cannot be lost.
    const data = b.before ?? {
      visible: false,
      publication: 'DRAFT',
      categoryInferred: true,
      stock: null,
      price: null,
      listPrice: null,
    };
    const stock = byId.get(b.id).stock;
    if ('stock' in data && stock !== data.stock && stock > 0)
      await movement(tx, operator, b.id, stock, (data.stock ?? 0) - stock, 'adjust', 'Khôi phục ' + run.id);
    const { updatedAt, ...fields } = data;
    const row = await tx.product.update({ where: { id: b.id }, data: fields, select: { updatedAt: true } });
    if (updatedAt) {
      const revision = restored.get(b.id);
      restored.set(b.id, {
        before: revision?.after === updatedAt ? revision.before : updatedAt,
        after: row.updatedAt.toISOString(),
      });
    } else restored.delete(b.id);
    if (b.origin) await tx.productOrigin.update({ where: { productId: b.id }, data: b.origin });
    if (!b.before)
      await tx.$executeRaw`UPDATE "ProductOrigin" SET payload=payload || '{"rolledBack":true}'::jsonb WHERE "productId"=${b.id}`;
  }
  await tx.researchRun.update({ where: { id: run.id }, data: { status: 'rolled_back' } });
  const prior = await tx.researchRun.findFirst({
    where: { kind: 'books-import', status: 'done' },
    orderBy: { createdAt: 'desc' },
    select: { id: true, result: true },
  });
  if (prior && restored.size) {
    const versions = new Map(prior.result.restoredVersions ?? []);
    for (const [id, revision] of restored) {
      const previous = versions.get(id);
      if (previous?.after === revision.before) revision.before = previous.before;
      versions.set(id, revision);
    }
    await tx.researchRun.update({
      where: { id: prior.id },
      data: { result: { ...prior.result, restoredVersions: [...versions] } },
    });
  }
  await tx.audit.create({ data: { actor: 'CLI local', action: 'Khôi phục kho FAHASA', target: run.id } });
  console.log(JSON.stringify({ restored: run.id, rows: snapshot.length, after: await stats(tx) }));
}
async function refresh() {
  const connected = await Promise.race([
    cache
      .connect()
      .then(() => true)
      .catch(() => false),
    new Promise((resolve) => setTimeout(() => resolve(false), 4000).unref()),
  ]);
  assert(connected, 'Không kết nối được Redis sau giao dịch. Chạy lại lệnh nhập để làm mới cache.');
  const old = await version('books');
  await invalidate(true);
  const books = await version('books');
  assert(books && books !== old, 'Không làm mới được cache books');
  console.log(JSON.stringify({ redis: { books, statistics: await version() } }));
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
      visible: true,
      coverUrl: true,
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
          assert(item, 'Mã nguồn không có trong JSON');
          assert.equal(raw.sourceId, b.sourceId);
          assert.equal(b.price, item.row.price, 'Giá bán');
          assert.equal(b.listPrice, item.row.originalPrice, 'Giá bìa');
          assert.equal(b.coverUrl, '/api/books/' + b.id + '/cover');
          assert(
            b.visible && b.publication === 'PUBLISHED' && b.stock >= 0 && b.stock != null,
            'Chưa kinh doanh',
          );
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
  const index = await rebuild(true);
  const adminIndex = await rebuild(false);
  assert(index?.books >= data.length && adminIndex?.books >= data.length);
  assert(index?.books > 0 && index.features > 0);
  const sample = books.find((b) => !b.deletedAt);
  const similar = sample ? await neighbors({ book: sample.id }, true) : [];
  if (sample && index.books > 1) assert(similar.length && similar.every((r) => r.id !== sample.id));
  const [stats] =
    await db.$queryRaw`SELECT pg_database_size(current_database())::float8 AS bytes,(SELECT count(*)::int FROM "Product" WHERE source='DEMO') AS demo`;
  const result = {
    database,
    dbBytes: stats.bytes,
    prices: {
      min: Math.min(...books.map((b) => b.price)),
      max: Math.max(...books.map((b) => b.price)),
      average: books.reduce((sum, b) => sum + b.price, 0) / books.length,
    },
    sourcePrices: books.filter((b) => b.listPrice != null).length,
    demo: stats.demo,
    books: books.length,
    covers: digests.size,
    bytes,
    edited,
    authors: credits.size,
    publishers: publishers.size,
    suppliers: suppliers.size,
    draft: books.filter((b) => b.publication === 'DRAFT').length,
    pendingReview: books.filter((b) => b.categoryInferred || b.category.name === 'Sách khác').length,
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
    const id =
      'validated-fahasa-' +
      checksum(
        data
          .map((d) => d.hash + d.meta.sha256)
          .sort()
          .join(''),
      );
    await db.researchRun.upsert({
      where: { id },
      create: { id, kind: 'catalog', status: 'done', config: { source }, result, finishedAt: new Date() },
      update: { result, finishedAt: new Date() },
    });
  }
}
try {
  const before = await stats(db);
  console.log(JSON.stringify({ before }));
  if (mode === 'rollback') {
    await transaction(rollback);
    await refresh();
  } else {
    const data = await validate(root);
    if (mode === 'verify') await verify(data);
    else {
      await classify(data);
      if (mode === 'preview') await plan(db, data);
      else {
        await transaction((tx) => write(tx, data, before));
        await refresh();
        await verify(data);
      }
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
