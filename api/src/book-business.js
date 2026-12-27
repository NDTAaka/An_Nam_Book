import { db } from '../prisma/store.js';
import { fail, string } from './security.js';
import { amount, audit, movement } from './operations.js';
import { neighbors, realBooks } from './book-index.js';

export async function cover(req, res) {
  const productId = req.params.id;
  const admin = ['admin', 'super_admin'].includes(req.user?.role);
  const where = {
    productId,
    isPrimary: true,
    product: {
      coverUrl: '/api/books/' + productId + '/cover',
      ...(admin ? {} : { visible: true, deletedAt: null, publication: 'PUBLISHED' }),
    },
  };
  const image = await db.productImage.findFirst({
    where,
    select: {
      id: true,
      sha256: true,
      mimeType: true,
      fileSize: true,
      product: { select: { visible: true } },
    },
  });
  if (!image) fail(404, 'Không tìm thấy ảnh bìa.');
  res.vary('Cookie').set({
    'Cache-Control': image.product.visible ? 'private, no-cache, must-revalidate' : 'private, no-store',
    'Content-Type': image.mimeType,
    'X-Content-Type-Options': 'nosniff',
    ETag: '"' + image.sha256 + '"',
  });
  const validators = req
    .get('If-None-Match')
    ?.split(',')
    .map((value) => value.trim().replace(/^W\//, ''));
  if (req.fresh || validators?.includes(res.get('ETag')) || validators?.includes('*'))
    return res.status(304).end();
  if (req.method === 'HEAD') return res.set('Content-Length', String(image.fileSize)).end();
  const bytes = await db.productImage.findFirstOrThrow({
    where: { ...where, id: image.id, sha256: image.sha256 },
    select: { imageData: true },
  });
  res.send(Buffer.from(bytes.imageData));
}

export function checkPublication(book) {
  if (
    book.visible &&
    (book.price == null ||
      (book.source === 'FAHASA' && book.price <= 0) ||
      book.stock == null ||
      book.categoryInferred)
  )
    fail(409, 'Cần giá bán, tồn kho và xác nhận danh mục trước khi hiện sách.');
}

const columns = { price: 'giá bán', listPrice: 'giá niêm yết', cost: 'giá nhập', stock: 'tồn kho' };
function changes(row) {
  const data = {};
  for (const [key, label] of Object.entries(columns)) {
    if (row[key] !== undefined)
      data[key] = amount(
        row[key],
        row.id + ' · ' + label,
        key === 'price' ? 1 : 0,
        key === 'stock' ? 1000000 : 100000000,
      );
  }
  if (!Object.keys(data).length) fail(400, 'Thiếu dữ liệu cần cập nhật cho ' + row.id);
  return data;
}

export async function verified(tx) {
  const proof = await tx.researchRun.findFirst({
    where: { kind: 'catalog', status: 'done' },
    select: { result: true },
  });
  return (
    proof?.result?.books === 1000 &&
    proof.result.covers === 1000 &&
    (await tx.product.count({ where: { source: 'FAHASA', images: { some: { isPrimary: true } } } })) === 1000
  );
}

export function installBusiness(api) {
  api.get('/admin/books/:id/similar', async (req, res) => {
    const matches = (await neighbors({ book: req.params.id }, false)).slice(0, 5);
    const books = await db.product.findMany({
      where: { ...realBooks, id: { in: matches.map((r) => r.id) } },
      select: { id: true, name: true, coverUrl: true },
    });
    res.json(
      matches.flatMap((m) => books.filter((b) => b.id === m.id).map((b) => ({ ...b, score: m.score }))),
    );
  });
  api.post('/admin/books/hide-demo', async (req, res) => {
    if (req.body.confirm !== true) fail(400, 'Hãy xác nhận thao tác.');
    res.json(
      await db.$transaction(async (tx) => {
        if (!(await verified(tx))) fail(409, 'Chưa kiểm chứng đủ 1.000 sách và bìa FAHASA.');
        const result = await tx.product.updateMany({
          where: { source: 'DEMO', visible: true },
          data: { visible: false },
        });
        await audit(tx, req.user, 'Ẩn sách mẫu', String(result.count));
        return result;
      }),
    );
  });
  api.patch('/admin/books/business', async (req, res) => {
    const { rows } = req.body;
    if (!Array.isArray(rows) || !rows.length || rows.length > 1000) fail(400, 'Chọn từ 1 đến 1.000 sách.');
    const ids = rows.map((r) => string(r?.id, 'mã sách', 60));
    if (new Set(ids).size !== ids.length) fail(400, 'Trùng mã sách.');
    const updates = rows.map(changes);
    res.json(
      await db.$transaction(
        async (tx) => {
          const books = await tx.$queryRaw`SELECT id,stock,price,"listPrice","updatedAt" FROM "Product"
        WHERE "deletedAt" IS NULL AND id=ANY(${ids}::text[]) ORDER BY id FOR UPDATE`;
          const byId = new Map(books.map((b) => [b.id, b]));
          for (const [i, id] of ids.entries()) {
            const old = byId.get(id),
              data = updates[i];
            if (!old) fail(400, 'Sách không tồn tại hoặc đã xóa · ' + id);
            if (rows[i].updatedAt && old.updatedAt.toISOString() !== rows[i].updatedAt)
              fail(409, 'Sách đã thay đổi, hãy tải lại · ' + id);
            const next = { ...old, ...data };
            if (next.listPrice != null && next.price > next.listPrice)
              fail(400, 'Giá bán vượt giá niêm yết · ' + id);
            await tx.product.update({ where: { id }, data, select: { id: true } });
            if (next.stock !== old.stock)
              await movement(
                tx,
                req.user,
                id,
                old.stock ?? 0,
                next.stock - (old.stock ?? 0),
                'adjust',
                'Cập nhật hàng loạt',
              );
          }
          await audit(tx, req.user, 'Cập nhật giá và kho', ids.join(', '));
          return { count: ids.length };
        },
        { timeout: 60000 },
      ),
    );
  });
}
