import { record } from './events.js';
import { randomUUID } from 'node:crypto';
import { db } from '../prisma/store.js';
import { digest, fail, string } from './security.js';
import { activeOrders, amount, audit, list, oneOf, optional, search, settings } from './operations.js';
import { flag, image, slug } from './catalog.js';

function windowDates(b) {
  const start = new Date(b.start),
    end = new Date(b.end);
  if (!(start < end)) fail(400, 'Thời gian kết thúc phải sau thời gian bắt đầu.');
  return { start, end };
}
function ids(value) {
  if (!Array.isArray(value) || value.length > 500) fail(400, 'Danh sách mã áp dụng không hợp lệ.');
  return [...new Set(value.map((v) => string(v, 'mã áp dụng')))];
}
async function content(tx, key, b, id) {
  const visible = flag(b.visible);
  if (key === 'coupon') {
    const code = string(b.code, 'mã', 40).toUpperCase();
    if (!/^[A-Z0-9_-]+$/.test(code)) fail(400, 'Mã chỉ gồm chữ Latin, số, gạch ngang và gạch dưới.');
    const kind = oneOf(b.kind, ['percent', 'fixed', 'shipping']);
    if (id && (await tx.coupon.findUniqueOrThrow({ where: { id } })).code !== code)
      fail(400, 'Mã đã tạo phải giữ nguyên.');
    const books = ids(b.books || []),
      categories = ids(b.categories || []);
    if (
      (await tx.product.count({ where: { id: { in: books } } })) !== books.length ||
      (await tx.category.count({ where: { id: { in: categories } } })) !== categories.length
    )
      fail(400, 'Có sách hoặc danh mục không tồn tại.');
    return {
      code,
      visible,
      kind,
      ...windowDates(b),
      books,
      categories,
      minimum: amount(b.minimum, 'đơn tối thiểu'),
      maximum: b.maximum ? amount(b.maximum, 'giảm tối đa', 1) : null,
      quota: amount(b.quota, 'lượt sử dụng', 1),
      perUser: amount(b.perUser, 'giới hạn mỗi khách', 1),
      value: kind === 'shipping' ? 0 : amount(b.value, 'mức giảm', 1, kind === 'percent' ? 100 : 100000000),
    };
  }
  if (key === 'review') return { visible, reply: optional(b.reply, 'phản hồi', 2000) };
  const data = { visible, title: string(b.title, 'tiêu đề'),
    image: key === 'post' && ['/art/hero.png','/art/literature.png','/art/arts.png'].includes(b.image)
      ? b.image : image(b.image) };
  if (key === 'post')
    return {
      ...data,
      slug: slug(b.slug || b.title),
      tag: string(b.tag, 'chủ đề'),
      summary: string(b.summary, 'tóm tắt', 1000),
      content: string(b.content, 'nội dung', 50000),
      seoTitle: optional(b.seoTitle, 'tiêu đề SEO'),
      seoDescription: optional(b.seoDescription, 'mô tả SEO', 500),
    };
  const link = string(b.link, 'đường dẫn', 500);
  if (
    !data.image ||
    !/^\/(?![/\\])/.test(link) ||
    new URL(link, 'https://shop.local').origin !== 'https://shop.local'
  )
    fail(400, 'Chọn ảnh và liên kết nội bộ bắt đầu bằng /.');
  return {
    ...data,
    ...windowDates(b),
    link,
    position: amount(b.position, 'thứ tự'),
    description: optional(b.description, 'mô tả', 1000),
  };
}
export function installPublic(api, customer) {
  api.get('/media/:id', async (req, res) => {
    const media = await db.media.findUniqueOrThrow({ where: { id: req.params.id } });
    res
      .set({
        'Content-Type': media.mime,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'public,max-age=31536000,immutable',
      })
      .send(Buffer.from(media.data));
  });
  api.get('/shop', async (req, res) => {
    const now = new Date();
    const [config, banners, posts] = await Promise.all([
      settings(),
      db.banner.findMany({
        where: { visible: true, start: { lte: now }, end: { gt: now } },
        orderBy: { position: 'asc' },
      }),
      db.post.findMany({ where: { visible: true }, orderBy: { createdAt: 'desc' } }),
    ]);
    res.json({ config, banners, posts });
  });
  api.get('/reviews/:id', async (req, res) =>
    res.json(
      await db.review.findMany({
        where: { productId: req.params.id, visible: true,product:{visible:true} },
        select: { id: true, content: true, stars: true, reply: true, user: { select: { name: true } } },
        orderBy: { createdAt: 'desc' },
      }),
    ),
  );
  api.post('/reviews/:id', customer, async (req, res) => {
    const userId = req.user.id,
      productId = req.params.id;
    if (!(await db.product.findFirst({ where: { id: productId, visible: true } })))
      fail(404, 'Không tìm thấy sách.');
    const data = {
      content: string(req.body.content, 'đánh giá', 2000),
      stars: amount(req.body.stars, 'số sao', 1, 5),
      visible: false,
      reply: null,
    };
    await db.$transaction(async tx=>{
    await tx.review.upsert({
      where: { productId_userId: { productId, userId } },
      update: data,
      create: { ...data, productId, userId },
    });
    await record(tx,req,{id:randomUUID(),type:'rate_product',productId,metadata:{stars:data.stars}});
    });
    res.json({ ok: true });
  });
}
export function installContent(api) {
  api.post('/admin/media', async (req, res) => {
    const source = string(req.body.data, 'ảnh', 1900000);
    const match = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(source);
    if (!match) fail(400, 'Chọn ảnh JPEG, PNG hoặc WebP dưới 1,3 MB.');
    const data = Buffer.from(match[2], 'base64'),
      header = data.subarray(0, 12).toString('hex');
    if (!{ jpeg: /^ffd8ff/, png: /^89504e470d0a1a0a/, webp: /^52494646.{8}57454250/ }[match[1]].test(header))
      fail(400, 'Dữ liệu ảnh không hợp lệ.');
    const id = digest(data);
    await db.media.createMany({ data: [{ id, data, mime: 'image/' + match[1] }], skipDuplicates: true });
    res.json({ url: '/api/media/' + id });
  });
  api.get('/admin/settings', async (req, res) => res.json(await settings()));
  api.put('/admin/settings', async (req, res) => {
    const b = req.body;
    const data = {
      name: string(b.name, 'tên cửa hàng'),
      logo: image(b.logo),
      email: optional(b.email, 'email'),
      hotline: optional(b.hotline, 'hotline'),
      address: optional(b.address, 'địa chỉ', 500),
      social: optional(b.social, 'mạng xã hội', 500),
      shippingFee: amount(b.shippingFee, 'phí giao hàng'),
      freeAt: amount(b.freeAt, 'ngưỡng miễn phí'),
      minStock: amount(b.minStock, 'ngưỡng tồn'),
      notifications: flag(b.notifications),
      returns: optional(b.returns, 'đổi trả', 4000),
      delivery: optional(b.delivery, 'giao hàng', 4000),
    };
    if (data.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) fail(400, 'Email không hợp lệ.');
    if (data.social && !/^https?:\/\//.test(data.social)) fail(400, 'Liên kết mạng xã hội không hợp lệ.');
    await db.$transaction([
      db.settings.upsert({ where: { id: 1 }, create: { id: 1, data }, update: { data } }),
      audit(db, req.user, 'Cập nhật cài đặt', data.name),
    ]);
    res.json(data);
  });
  for (const [key, label] of Object.entries({
    coupon: 'mã giảm giá',
    review: 'đánh giá',
    banner: 'banner',
    post: 'bài viết',
  })) {
    const url = '/admin/' + key + 's';
    api.get(url, async (req, res) => {
      const q = req.query;
      const where =
        key === 'review'
          ? {
              product: { name: { contains: String(q.q || ''), mode: 'insensitive' } },
              stars: q.stars ? amount(+q.stars, 'số sao', 1, 5) : undefined,
            }
          : search(q, [key === 'coupon' ? 'code' : 'title']);
      const options = {
        where,
        orderBy: {
          [key === 'coupon' ? 'start' : key === 'banner' ? 'position' : 'createdAt']:
            key === 'banner' ? 'asc' : 'desc',
        },
      };
      if (key === 'review')
        options.include = { user: { select: { name: true } }, product: { select: { name: true } } };
      const result = await list(db[key], q, options);
      if (key === 'coupon') {
        const used = await db.order.groupBy({
          by: ['coupon'],
          where: { coupon: { in: result.rows.map((r) => r.code) }, status: activeOrders },
          _count: true,
        });
        for (const row of result.rows) row.used = used.find((c) => c.coupon === row.code)?._count || 0;
      }
      if (key === 'review' && result.total) {
        const pairs = result.rows.map(({ userId, productId }) => ({
          productId,
          order: { userId, status: 'completed' },
        }));
        const purchases = await db.orderItem.findMany({
          where: { OR: pairs },
          select: { productId: true, order: { select: { userId: true } } },
        });
        for (const row of result.rows)
          row.purchased = purchases.some(
            (p) => p.productId === row.productId && p.order.userId === row.userId,
          );
      }
      res.json(result);
    });
    async function save(req, res) {
      const { id } = req.params;
      res.json(
        await db.$transaction(async (tx) => {
          const data = await content(tx, key, req.body, id);
          const row = id ? await tx[key].update({ where: { id }, data }) : await tx[key].create({ data });
          await audit(tx, req.user, 'Cập nhật ' + label, row.code || row.title || row.id);
          return row;
        }),
      );
    }
    if (key !== 'review') api.post(url, save);
    api.put(url + '/:id', save);
  }
}
