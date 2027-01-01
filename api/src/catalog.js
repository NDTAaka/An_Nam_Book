import { Prisma } from '../prisma/store.js';
import { checkPublication, installBusiness, verified } from './book-business.js';
import { randomUUID } from 'node:crypto';
import { db } from '../prisma/store.js';
import { fail, string } from './security.js';
import { amount, audit, identity, list, movement, oneOf, optional, search, period } from './operations.js';
import { lowStock } from './statistics.js';

export function slug(value) {
  const result = string(value, 'đường dẫn')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return string(result, 'đường dẫn');
}
export function image(value) {
  if (!value) return null;
  if (!/^\/api\/media\/[a-f0-9]{64}$/.test(value)) fail(400, 'Ảnh không hợp lệ.');
  return value;
}
export function flag(value) {
  if (typeof value !== 'boolean') fail(400, 'Trạng thái không hợp lệ.');
  return value;
}
const entities = { categories: 'category', authors: 'author', publishers: 'publisher' };
const optionalInt = (n, label) => (n == null || n === '' ? null : amount(n, label));
function fields(raw) {
  const data = {};
  for (const k of ['language', 'dimensions', 'binding', 'keywords', 'summary'])
    data[k] = optional(raw?.[k], 'thông tin sách', 1000);
  for (const k of ['year', 'weight', 'pages'])
    data[k] = raw?.[k] ? amount(raw[k], k, 1, k === 'year' ? 2200 : 1000000) : null;
  return data;
}
async function saveBook(tx, user, raw, id) {
  if (!raw || typeof raw !== 'object') fail(400, 'Dữ liệu sách không hợp lệ.');
  const key = id || string(raw.id, 'mã sách', 60);
  if (!/^[A-Za-z0-9_-]+$/.test(key)) fail(400, 'Mã sách chỉ gồm chữ Latin, số, gạch ngang hoặc gạch dưới.');
  const name = string(raw.name, 'tên sách'),
    categoryId = string(raw.categoryId, 'danh mục');
  const isbn = optional(raw.isbn, 'ISBN', 20)?.replace(/[- ]/g, '') || null;
  if (isbn && !/^(?:\d{9}[\dX]|\d{13})$/.test(isbn)) fail(400, 'ISBN phải có 10 hoặc 13 ký tự.');
  const price = optionalInt(raw.price, 'giá bán'),
    listPrice = optionalInt(raw.listPrice, 'giá niêm yết');
  if (listPrice != null && listPrice < price) fail(400, 'Giá niêm yết phải lớn hơn hoặc bằng giá bán.');
  const authorNames = [
    ...new Set(
      string(raw.author, 'tác giả', 500)
        .split(';')
        .map((n) => string(n, 'tác giả')),
    ),
  ];
  await tx.author.createMany({ data: authorNames.map((name) => ({ name })), skipDuplicates: true });
  const authors = authorNames.map((name) => ({ name }));
  const releasedAt = raw.releasedAt ? new Date(raw.releasedAt) : null;
  if (releasedAt && isNaN(+releasedAt)) fail(400, 'Ngày phát hành không hợp lệ.');
  if (raw.gallery && (!Array.isArray(raw.gallery) || raw.gallery.length > 12))
    fail(400, 'Tối đa 12 ảnh phụ.');
  const data = {
    name,
    slug: slug(raw.slug || name),
    isbn,
    categoryId,
    author: authorNames.join('; '),
    authors: id ? { set: authors } : { connect: authors },
    description: string(raw.description, 'nội dung', 30000),
    price,
    listPrice,
    visible: flag(raw.visible),
    releasedAt,
    publisherId: optional(raw.publisherId, 'nhà xuất bản'),
    coverUrl: id && raw.coverUrl === '/api/books/' + id + '/cover' ? raw.coverUrl : image(raw.coverUrl),
    gallery: (raw.gallery || []).map(image),
    featured: flag(raw.featured ?? false),
    isNew: flag(raw.isNew ?? false),
    details: fields(raw.details),
    stock: raw.stock == null || raw.stock === '' ? null : amount(raw.stock, 'tồn kho', 0, 1000000),
  };
  if (raw.cost !== undefined) data.cost = optionalInt(raw.cost, 'giá nhập');
  let before = 0;
  if (id) {
    const [old] =
      await tx.$queryRaw`SELECT stock,"deletedAt",source,"categoryId","categoryInferred","coverUrl",publication,"updatedAt" FROM "Product" WHERE id=${id} FOR UPDATE`;
    if (!old || old.deletedAt) fail(409, 'Hãy khôi phục sách trước khi sửa.');
    before = old.stock;
    if (data.coverUrl?.startsWith('/api/books/') && data.coverUrl !== old.coverUrl)
      fail(400, 'Ảnh bìa không hợp lệ.');
    data.categoryInferred =
      old.categoryInferred && categoryId === old.categoryId && raw.confirmCategory !== true;
    if (before != null && data.stock == null) fail(400, 'Không được xóa số lượng đã ghi nhận.');
    if (raw.updatedAt && raw.updatedAt !== old.updatedAt.toISOString())
      fail(409, 'Sách đã thay đổi, hãy tải lại.');
    checkPublication({ ...data, source: old.source });
    if (raw.originalStock !== undefined && raw.originalStock !== before)
      fail(409, 'Tồn kho đã thay đổi. Hãy tải lại sách.');
  }
  if (!id) checkPublication(data);
  if (!data.visible && (data.price == null || data.stock == null || data.categoryInferred))
    data.publication = 'DRAFT';
  const row = id
    ? await tx.product.update({ where: { id }, data })
    : await tx.product.create({ data: { ...data, id: key } });
  if (data.stock != null && before !== data.stock)
    await movement(
      tx,
      user,
      key,
      before ?? 0,
      data.stock - (before ?? 0),
      'adjust',
      id ? 'Sửa số lượng trên hồ sơ sách' : 'Tồn đầu kỳ',
    );
  await audit(tx, user, id ? 'Sửa sách' : 'Thêm sách', key);
  return row;
}
export function installCatalog(api) {
  installBusiness(api);
  api.get('/admin/options', async (req, res) => {
    const entries = await Promise.all(
      Object.entries(entities).map(async ([path, key]) => [
        path,
        await db[key].findMany({
          select: { id: true, name: true, visible: true },
          orderBy: [{ position: 'asc' }, { name: 'asc' }],
        }),
      ]),
    );
    res.json(Object.fromEntries(entries));
  });
  for (const [path, key] of Object.entries(entities)) {
    const url = '/admin/' + path;
    api.get(url, async (req, res) =>
      res.json(
        await list(db[key], req.query, {
          where: search(req.query, ['name']),
          orderBy: [{ position: 'asc' }, { name: 'asc' }],
          include: { _count: { select: { products: true } } },
        }),
      ),
    );
    async function save(req, res) {
      const { id } = req.params,
        b = req.body;
      const row = await db.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(810041)`;
        const data = {
          name: string(b.name, 'tên'),
          position: amount(b.position ?? 0, 'thứ tự'),
          visible: flag(b.visible),
          image: image(b.image),
          description: optional(b.description, 'mô tả', 4000),
        };
        if (
          await tx[key].findFirst({
            where: { name: { equals: data.name, mode: 'insensitive' }, NOT: id ? { id } : undefined },
          })
        )
          fail(409, 'Tên đã tồn tại.');
        if (key === 'category') {
          data.parentId = optional(b.parentId, 'danh mục cha');
          if (data.parentId) {
            const nodes = new Map(
              (await tx.category.findMany({ select: { id: true, parentId: true } })).map((c) => [
                c.id,
                c.parentId,
              ]),
            );
            for (let cursor = data.parentId; cursor; cursor = nodes.get(cursor)) {
              if (!nodes.has(cursor) || cursor === id)
                fail(400, 'Danh mục cha không tồn tại hoặc tạo vòng lặp.');
            }
          }
        }
        const result = id
          ? await tx[key].update({ where: { id }, data })
          : await tx[key].create({ data: { id: randomUUID(), ...data } });
        if (key === 'author' && id) {
          await tx.$executeRaw`UPDATE "Product" p SET author=(
            SELECT string_agg(a.name,'; ' ORDER BY a.name) FROM "Author" a JOIN "_AuthorToProduct" j ON j."A"=a.id WHERE j."B"=p.id)
            WHERE p.id IN (SELECT "B" FROM "_AuthorToProduct" WHERE "A"=${id})`;
        }
        await audit(
          tx,
          req.user,
          'Cập nhật ' + { category: 'danh mục', author: 'tác giả', publisher: 'nhà xuất bản' }[key],
          data.name,
        );
        return result;
      });
      res.json(row);
    }
    api.post(url, save);
    api.put(url + '/:id', save);
  }
  api.get(['/admin/books', '/admin/inventory'], async (req, res) => {
    const q = req.query,
      where = search(q, ['name', 'isbn', 'author', 'id', 'sourceId']);
    where.deletedAt = q.status === 'deleted' ? { not: null } : null;
    if (q.status === 'draft' || q.status === 'hidden' || q.status === 'visible')
      where.publication = { draft: 'DRAFT', hidden: 'HIDDEN', visible: 'PUBLISHED' }[q.status];
    if (q.source) where.source = oneOf(q.source, ['FAHASA', 'MANUAL', 'DEMO']);
    if (q.missing === 'review') where.AND = { OR: [{categoryInferred:true}, {category:{name:'Sách khác'}}] };
    if (q.missing === 'price') where.AND = { price: null };
    if (q.missing === 'stock') where.AND = { stock: null };
    if (q.missing === 'details')
      where.AND = {
        OR: [
          { price: null },
          { stock: null },
          { listPrice: null },
          { cost: null },
          { isbn: null },
          { categoryInferred: true },
          { details: { path: ['pages'], equals: Prisma.AnyNull } },
        ],
      };
    if (q.categoryId) where.categoryId = string(q.categoryId, 'danh mục');
    if (q.min || q.max)
      where.price = {
        gte: q.min ? amount(+q.min, 'giá') : 0,
        lte: q.max ? amount(+q.max, 'giá') : undefined,
      };
    if (q.stock === 'low') where.id = { in: (await lowStock()).map((b) => b.id) };
    if (q.stock === 'empty') where.stock = 0;
    if (q.stock === 'available') where.stock = { gt: 0 };
    const sort = oneOf(q.sort || 'id', ['id', 'price', 'name', 'stock', 'createdAt']);
    const size = req.path.endsWith('/books') ? 20 : 15;
    const result = await list(
      db.product,
      { size, ...q },
      {
        where,
        include: { category: true, publisher: true, supplier: true },
        orderBy: [{ [sort]: q.dir === 'desc' ? 'desc' : 'asc' }, { id: 'asc' }],
      },
    );
    if (req.path.endsWith('/books')) {
      result.canHideDemo = await verified(db);
      const ids = result.rows.filter((b) => b.source === 'FAHASA').map((b) => b.id);
      if (ids.length) {
        const records = await db.$queryRaw`SELECT "productId", payload->>'author' "originalAuthor",
          payload->>'suggestedCategory' "suggestedCategory", (payload->>'similarity')::float8 similarity
          FROM "ProductOrigin" WHERE "productId"=ANY(${ids}::text[])`;
        const metadata = new Map(records.map((r) => [r.productId, r]));
        for (const book of result.rows) book.importInfo = metadata.get(book.id);
      }
    }
    const sold = await db.orderItem.groupBy({
      by: ['productId'],
      where: { productId: { in: result.rows.map((b) => b.id) }, order: { status: 'completed' } },
      _sum: { quantity: true },
    });
    const counts = new Map(sold.map((s) => [s.productId, s._sum.quantity]));
    for (const b of result.rows) b.sold = counts.get(b.id) || 0;
    res.json(result);
  });
  api.post('/admin/products', async (req, res) =>
    res.status(201).json(await db.$transaction((tx) => saveBook(tx, req.user, req.body))),
  );
  api.put('/admin/products/:id', async (req, res) =>
    res.json(await db.$transaction((tx) => saveBook(tx, req.user, req.body, req.params.id))),
  );
  api.post('/admin/books/import', async (req, res) => {
    const rows = req.body.rows;
    if (!Array.isArray(rows) || !rows.length || rows.length > 300)
      fail(400, 'Mỗi lần nhập từ 1 đến 300 sách.');
    await db.$transaction(
      async (tx) => {
        for (const [i, row] of rows.entries()) {
          try {
            await saveBook(tx, req.user, row);
          } catch (e) {
            if (e.status || e.code === 'P2002' || e.code === 'P2003')
              fail(
                400,
                'Dòng ' +
                  (i + 2) +
                  ' · ' +
                  (e.status ? e.message : 'Trùng mã, ISBN, đường dẫn hoặc sai mã liên kết.'),
              );
            throw e;
          }
        }
      },
      { timeout: 60000 },
    );
    res.json({ count: rows.length });
  });
  api.patch('/admin/books', async (req, res) => {
    const { ids, action } = req.body;
    if (!Array.isArray(ids) || !ids.length || ids.length > 100) fail(400, 'Chọn từ 1 đến 100 sách.');
    oneOf(action, ['show', 'hide', 'delete', 'restore']);
    const keys = ids.map((id) => string(id, 'mã sách', 60));
    const data = { visible: action === 'show' };
    if (action === 'delete' || action === 'restore') data.deletedAt = action === 'delete' ? new Date() : null;
    res.json(
      await db.$transaction(async (tx) => {
        if (action === 'show') {
          const books =
            await tx.$queryRaw`SELECT source,price,stock,"categoryInferred" FROM "Product" WHERE id=ANY(${keys}::text[]) ORDER BY id FOR UPDATE`;
          for (const book of books) checkPublication({ ...book, visible: true });
        }
        const result = await tx.product.updateMany({
          where: {
            id: { in: keys },
            deletedAt: action === 'restore' ? { not: null } : null,
          },
          data,
        });
        await audit(
          tx,
          req.user,
          { show: 'Hiện', hide: 'Ẩn', delete: 'Xóa mềm', restore: 'Khôi phục' }[action] + ' sách',
          ids.join(', '),
        );
        return result;
      }),
    );
  });
  api.post('/admin/inventory/:id', async (req, res) => {
    const { id } = req.params,
      b = req.body;
    const kind = oneOf(b.kind, ['in', 'out', 'adjust', 'threshold']),
      reason = string(b.reason, 'lý do', 500);
    const n = amount(b.quantity, 'số lượng', kind === 'in' || kind === 'out' ? 1 : 0, 1000000);
    res.json(
      await db.$transaction(async (tx) => {
        const [book] = await tx.$queryRaw`SELECT stock FROM "Product" WHERE id=${id} FOR UPDATE`;
        if (!book) fail(404, 'Không tìm thấy sách.');
        const requestId = optional(b.requestId, 'mã giao dịch', 80);
        if (requestId) {
          const prior = await tx.movement.findUnique({ where: { id: requestId } });
          if (prior) {
            const quantity = prior.kind === 'adjust' ? prior.after : Math.abs(prior.delta);
            if (
              prior.actor !== identity(req.user) ||
              prior.productId !== id ||
              prior.kind !== kind ||
              quantity !== n ||
              prior.reason !== reason
            )
              fail(409, 'Mã giao dịch đã được sử dụng.');
            return prior;
          }
        }
        if (kind === 'threshold') await tx.product.update({ where: { id }, data: { minStock: n } });
        else {
          if (book.stock == null && kind === 'out') fail(409, 'Chưa nhập tồn đầu kỳ.');
          book.stock ??= 0;
          const delta = kind === 'adjust' ? n - book.stock : kind === 'in' ? n : -n;
          if (book.stock + delta < 0) fail(409, 'Tồn kho không đủ.');
          await tx.product.update({ where: { id }, data: { stock: book.stock + delta } });
          await movement(tx, req.user, id, book.stock, delta, kind, reason, null, requestId || undefined);
        }
        return audit(tx, req.user, 'Cập nhật kho', id + ' · ' + reason);
      }),
    );
  });
  api.get('/admin/movements', async (req, res) => {
    const q = req.query,
      where = { productId: q.productId || undefined, at: period(q) };
    const [result, stats] = await Promise.all([
      list(db.movement, q, { where, orderBy: [{ at: 'desc' }, { id: 'asc' }] }),
      db.movement.groupBy({ by: ['kind'], where, _sum: { delta: true } }),
    ]);
    res.json({ ...result, stats });
  });
}
