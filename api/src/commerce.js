import { randomUUID } from 'node:crypto';
import { db } from '../prisma/store.js';
import { fail, string, number } from './security.js';
import { record } from './events.js';

export const withLines = { items: { orderBy: { productId: 'asc' } } };
async function lockUser(tx, id) {
  await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id"=${id} FOR UPDATE`;
}
export async function getCart(id, tx = db) {
  const items = await tx.cartItem.findMany({ where: { userId: id }, include: { product: true },
  orderBy: { productId: 'asc' } });
  return { items, total: items.reduce((s, i) => s + i.product.price * i.quantity, 0) };
}
export async function changeCart(req, mode) {
  const userId = req.user.id,
    productId = string(req.params.id, 'mã sách'),
    quantity = mode === 'delete' ? 0 : number(req.body.quantity, 1, 999, 'số lượng');
  const eventId = mode === 'add' ? string(req.body.eventId, 'mã sự kiện') : null;
  return db.$transaction(async tx => {
    await lockUser(tx, userId);
    const key = { userId_productId: { userId, productId } };
    const old = await tx.cartItem.findUnique({ where: key });
    if (eventId) {
      const existing = await tx.event.findUnique({ where: { id: eventId } });
      if (existing) {
        if (existing.type !== 'add_to_cart' || existing.userId !== userId || existing.productId !== productId) fail(409,
          'Mã sự kiện đã dùng.');
        return getCart(userId, tx);
      }
    }
    if (mode === 'delete') await tx.cartItem.deleteMany({ where: { userId, productId } });
    else {
      if (mode === 'set' && !old) fail(404, 'Sách không có trong giỏ.');
      const product = await tx.product.findUnique({ where: { id: productId } });
      const next = quantity + (mode === 'add' ? (old?.quantity ?? 0) : 0);
      if (!product?.visible || product.stock < next || next > 999) fail(409,
      'Số lượng vượt quá tồn kho hoặc sách đã ẩn.');
      await tx.cartItem.upsert({ where: key, create: { userId, productId, quantity: next }, update: { quantity: next } });
      if (eventId) await record(tx, req, { id: eventId, type: 'add_to_cart', productId });
    }
    return getCart(userId, tx);
  });
}
export async function checkout(req) {
  const userId = req.user.id;
  const requestId = string(req.body.requestId, 'mã yêu cầu');
  return db.$transaction(async tx => {
    await lockUser(tx, userId);
    const existing = await tx.order.findUnique({ where: { userId_requestId: { userId, requestId } },
    include: withLines });
    if (existing) return existing;
    const recipient = string(req.body.recipient, 'tên người nhận', 100),
      address = string(req.body.address, 'địa chỉ', 500);
    const phone = string(req.body.phone, 'điện thoại', 15);
    if (!/^\+?[0-9]{9,14}$/.test(phone)) fail(400, 'Điện thoại không hợp lệ.');
    const cart = await tx.cartItem.findMany({ where: { userId }, orderBy: { productId: 'asc' } });
    if (!cart.length) fail(409, 'Giỏ hàng đang trống.');
    const items = [];
    // Giữ cùng thứ tự khóa sản phẩm khi hai giỏ có nhiều đầu sách trùng nhau.
    for (const { productId, quantity } of cart) {
      const changed = await tx.product.updateMany({ where: { id: productId, visible: true, stock: { gte: quantity } },
        data: { stock: { decrement: quantity } } });
      if (!changed.count) fail(409, 'Sách ' + productId + ' đã hết hoặc không đủ số lượng.');
      const { name, price } = await tx.product.findUniqueOrThrow({ where: { id: productId } });
      items.push({ productId, quantity, price, title: name });
    }
    const total = items.reduce((s, i) => s + i.price * i.quantity, 0);
    number(total, 0, 2147483647, 'tổng đơn hàng');
    const order = await tx.order.create({ data: { userId, requestId, recipient, address, phone, total,
        items: { create: items } }, include: withLines });
    await record(tx, req, { id: randomUUID(), type: 'purchase', orderId: order.id });
    await tx.cartItem.deleteMany({ where: { userId } });
    return order;
  }, { timeout: 15000 });
}
export async function transition(req, status) {
  const id = req.params.id;
  return db.$transaction(async tx => {
    await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id"=${id} FOR UPDATE`;
    const order = await tx.order.findUnique({ where: { id }, include: withLines });
    if (!order || (req.user.role !== 'admin' && order.userId !== req.user.id)) fail(404, 'Không tìm thấy đơn.');
    if (status === order.status) return order;
    const allowed = { pending: ['cancelled', 'confirmed'], confirmed: ['completed'] };
    if (!allowed[order.status]?.includes(status)) fail(409, 'Chuyển trạng thái không hợp lệ.');
    if (status === 'cancelled') {
      for (const item of order.items) {
        await tx.product.update({
          where: { id: item.productId },
          data: { stock: { increment: item.quantity } },
        });
      }
    }
    return tx.order.update({ where: { id }, data: { status }, include: withLines });
  });
}
