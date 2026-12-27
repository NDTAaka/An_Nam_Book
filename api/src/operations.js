import { allocateDiscount } from './discounts.js';
import { db, cache } from '../prisma/store.js';
import { fail, number, string } from './security.js';
import { dateRange } from './metrics.js';

export const identity = (u) => u.name + ' · ' + u.id;
export const audit = (tx, user, action, target) =>
  tx.audit.create({ data: { actor: identity(user), action, target } });
export const settings = async (tx = db) => (await tx.settings.findUnique({ where: { id: 1 } }))?.data || {};
export const safeUser = {
  id: true,
  name: true,
  email: true,
  phone: true,
  role: true,
  createdAt: true,
  locked: true,
  lockReason: true,
};
export const oneOf = (value, values) => {
  if (!values.includes(value)) fail(400, 'Lựa chọn không hợp lệ.');
  return value;
};
export const amount = (value, label, min = 0, max = 100000000) => number(value, min, max, label);
export const optional = (value, label, max = 180) =>
  value == null || value === '' ? null : string(value, label, max);
export function period(q) {
  try {
    return dateRange(q.from, q.to);
  } catch (e) {
    fail(400, e.message);
  }
}
export function paging(q) {
  const page = amount(Number(q.page || 1), 'trang', 1, 1000000);
  const take = amount(Number(q.size || 15), 'kích thước trang', 1, 100);
  return { take, skip: (page - 1) * take };
}
export async function list(model, q, options) {
  const [rows, total] = await Promise.all([
    model.findMany({ ...options, ...paging(q) }),
    model.count({ where: options.where }),
  ]);
  return { rows, total };
}
export function search(q, fields) {
  if (!q.q) return {};
  return {
    OR: fields.map((field) => ({ [field]: { contains: string(q.q, 'tìm kiếm'), mode: 'insensitive' } })),
  };
}
export function guard(req, res, next) {
  const role = req.user.role,
    resource = req.path.split('/')[1].toLowerCase();
  if (
    !['admin', 'super_admin', 'staff'].includes(role) ||
    (role === 'staff' && !['orders', 'inventory', 'movements', 'alerts'].includes(resource)) ||
    (role !== 'super_admin' && ['users', 'settings', 'audit'].includes(resource))
  )
    fail(403, 'Bạn không có quyền thực hiện thao tác này.');
  next();
}
export const versionKey = () => 'revision:' + new URL(process.env.DATABASE_URL).pathname;
export async function version(scope = 'statistics') {
  if (cache?.isReady)
    try {
      return (await cache.get(versionKey() + ':' + scope)) || '0';
    } catch {}
  return null;
}
export async function invalidate(catalog) {
  if (cache?.isReady)
    try {
      const batch = cache.multi().incr(versionKey() + ':statistics');
      if (catalog) batch.incr(versionKey() + ':books');
      await batch.exec();
    } catch {}
}
export function movement(tx, user, productId, before, delta, kind, reason, orderId = null, id) {
  return tx.movement.create({
    data: {
      id,
      productId,
      before,
      delta,
      after: before + delta,
      kind,
      reason,
      actor: identity(user),
      orderId,
    },
  });
}
export const activeOrders = { notIn: ['cancelled', 'returned'] };
export async function pricing(tx, userId, items, code, lock = false) {
  const config = await settings(tx);
  const subtotal = items.reduce((s, i) => s + i.product.price * i.quantity, 0);
  const shippingFee = !subtotal || (config.freeAt && subtotal >= config.freeAt) ? 0 : config.shippingFee || 0;
  let weights = items.map(() => 0);
  let discount = 0,
    shippingDiscount = 0;
  if (code) {
    code = string(code, 'mã giảm giá', 40).toUpperCase();
    if (lock) await tx.$queryRaw`SELECT id FROM "Coupon" WHERE code=${code} FOR UPDATE`;
    const coupon = await tx.coupon.findUnique({ where: { code } });
    const now = new Date();
    if (!coupon?.visible || now < coupon.start || now >= coupon.end)
      fail(400, 'Mã giảm giá không còn hiệu lực.');
    const where = { coupon: code, status: activeOrders };
    if (
      (await tx.order.count({ where })) >= coupon.quota ||
      (await tx.order.count({ where: { ...where, userId } })) >= coupon.perUser
    )
      fail(400, 'Đã hết lượt sử dụng mã.');
    weights = items.map((i) =>
      (!coupon.books.length && !coupon.categories.length) ||
      coupon.books.includes(i.productId) ||
      coupon.categories.includes(i.product.categoryId)
        ? i.quantity * i.product.price
        : 0,
    );
    const eligible = weights.reduce((s, n) => s + n, 0);
    if (!eligible || subtotal < coupon.minimum) fail(400, 'Giỏ hàng chưa đủ điều kiện áp dụng mã.');
    const value = coupon.kind === 'percent' ? Math.floor((eligible * coupon.value) / 100) : coupon.value;
    discount =
      coupon.kind === 'shipping' ? shippingFee : Math.min(value, coupon.maximum ?? eligible, eligible);
    if (coupon.kind === 'shipping') shippingDiscount = discount;
    if (!discount) fail(400, 'Mã này không làm giảm tổng tiền.');
  }
  return {
    subtotal,
    lineDiscounts: allocateDiscount(weights, discount - shippingDiscount),
    shippingFee,
    shippingDiscount,
    discount,
    coupon: code || null,
    total: subtotal + shippingFee - discount,
  };
}
