import { randomUUID } from 'node:crypto';
import { db } from '../prisma/store.js';
import { digest, fail, string, number } from './security.js';
import { addAddress, destination, lockUser, ownedAddress, isCurrent } from './addresses.js';
import { record } from './events.js';

export const withLines = { items: { orderBy: { productId: 'asc' } } };
export async function getCart(id, tx = db) {
  const items = await tx.cartItem.findMany({ where: { userId: id }, include: { product: true },
  orderBy: { productId: 'asc' } });
  const total = items.reduce((s, i) => s + i.product.price * i.quantity, 0);
  const quote = digest(JSON.stringify(items.map(({ productId, product, quantity }) =>
    [productId, quantity, product.price, product.stock, product.visible])));
  return { items, subtotal: total, shippingFee: 0, total, quote };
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
      if (!product?.visible) fail(409, 'Sách đã ngừng bán.');
      if (product.stock < next || next > 999) fail(409,
        product.name + ' · Số lượng tối đa trong giỏ là ' + Math.min(product.stock,999) + ' cuốn.');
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
    const saved = req.body.addressId ? await ownedAddress(tx, userId, req.body.addressId) : null;
    let shipping;
    if (saved && isCurrent(saved)) {
      if (req.body.reviewedAddress !== JSON.stringify([saved.recipient, saved.phone, saved.address, saved.note]))
        fail(409, 'Địa chỉ đã thay đổi. Hãy chọn lại địa chỉ trong sổ.');
      shipping = saved;
    } else {
      shipping = destination(req.body.delivery);
    }
    // Keep the reviewed price, stock and visibility stable through the purchase.
    await tx.$queryRaw`SELECT p.id FROM "Product" p JOIN "CartItem" c ON c."productId"=p.id
      WHERE c."userId"=${userId} ORDER BY p.id FOR UPDATE OF p`;
    const cart = await getCart(userId, tx);
    if (cart.quote !== req.body.quote || !cart.items.length ||
        cart.items.some(i => !i.product.visible || i.product.stock < i.quantity))
      throw Object.assign(Error('Giỏ hàng đã thay đổi. Vui lòng kiểm tra lại trước khi đặt.'), { status: 409, cart });
    if (req.body.saveAddress === true && shipping !== saved) {
      if (saved) await tx.address.update({ where: { id: saved.id }, data: shipping });
      else await addAddress(tx, userId, shipping);
    }
    const { recipient, address, phone, note } = shipping;
    const items = [];
    // Giữ cùng thứ tự khóa sản phẩm khi hai giỏ có nhiều đầu sách trùng nhau.
    for (const { productId, quantity, product } of cart.items) {
      const changed = await tx.product.updateMany({ where: { id: productId, visible: true, stock: { gte: quantity } },
        data: { stock: { decrement: quantity } } });
      if (!changed.count) fail(409, 'Sách ' + productId + ' đã hết hoặc không đủ số lượng.');
      items.push({ productId, quantity, price: product.price, title: product.name });
    }
    const total = items.reduce((s, i) => s + i.price * i.quantity, 0);
    number(total, 0, 2147483647, 'tổng đơn hàng');
    const order = await tx.order.create({ data: { userId, requestId, recipient, address, phone, note, total,
        items: { create: items } }, include: withLines });
    await record(tx, req, { id: randomUUID(), type: 'purchase', orderId: order.id });
    await tx.cartItem.deleteMany({ where: { userId } });
    return order;
  }, { timeout: 15000 });
}
export async function transition(req, status, manage = false) {
  const id = req.params.id;
  return db.$transaction(async tx => {
    await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id"=${id} FOR UPDATE`;
    const order = await tx.order.findUnique({ where: { id }, include: withLines });
    if (!order || (!manage && order.userId !== req.user.id)) fail(404, 'Không tìm thấy đơn.');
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
