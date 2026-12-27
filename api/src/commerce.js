import { methods } from './gateways.js';
import { randomUUID } from 'node:crypto';
import { db } from '../prisma/store.js';
import { digest, fail, string, number } from './security.js';
import { addAddress, destination, lockUser, ownedAddress, isCurrent } from './addresses.js';
import { pricing, audit, movement, identity, optional, oneOf } from './operations.js';
import { lifecycle, record } from './events.js';

export const withLines = { items: { orderBy: { productId: 'asc' } } };
export async function getCart(id, tx = db, coupon, lock=false) {
  const items = await tx.cartItem.findMany({ where: { userId: id }, include: { product: {include:{category:true}} },
  orderBy: { productId: 'asc' } });
  // Keep unavailable lines removable without returning the unpublished product.
  for(const item of items){
    if(!item.product.visible)item.product={id:item.productId,visible:false,name:'Sách đã ngừng bán',price:null,stock:null};
  }
  const totals=await pricing(tx,id,items,coupon,lock);
  const quote=digest(JSON.stringify([totals,items.map(({productId,product,quantity})=>
    [productId,quantity,product.price,product.stock,product.visible])]));
  return {items,...totals,quote};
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
      // A retry must be harmless even if analytics are disabled or already pruned.
      const id = digest(userId + ':' + eventId);
      const fingerprint = digest(JSON.stringify([productId,quantity]));
      const previous = await tx.cartRequest.findUnique({where:{id}});
      if(previous){
        if(previous.fingerprint!==fingerprint)fail(409,'Yêu cầu trước có nội dung khác.');
        return getCart(userId,tx);
      }
      await tx.cartRequest.create({data:{id,fingerprint}});
      const existing = await tx.event.findUnique({ where: { id: eventId } });
      if (existing) {
        if (existing.type !== 'add_to_cart' || existing.userId !== userId || existing.productId !== productId) fail(409,
          'Mã sự kiện đã dùng.');
        return getCart(userId, tx);
      }
    }
    if (mode === 'delete') {
      if(old) {
        await tx.cartItem.delete({where:key});
        await record(tx,req,{id:randomUUID(),type:'remove_cart',productId});
      }
    }
    else {
      if (mode === 'set' && !old) fail(404, 'Sách không có trong giỏ.');
      const product = await tx.product.findUnique({ where: { id: productId } });
      const next = quantity + (mode === 'add' ? (old?.quantity ?? 0) : 0);
      if (!product?.visible) fail(409, 'Sách đã ngừng bán.');
      if (product.stock < next || next > 999) fail(409,
        product.name + ' · Số lượng tối đa trong giỏ là ' + Math.min(product.stock,999) + ' cuốn.');
      await tx.cartItem.upsert({ where: key, create: { userId, productId, quantity: next }, update: { quantity: next } });
      if(mode==='set'&&old.quantity!==next)await record(tx,req,{id:randomUUID(),type:'update_cart_quantity',productId,metadata:{quantity:next}});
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
    const cart = await getCart(userId, tx, req.body.coupon,true);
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
      items.push({productId,quantity,lineDiscount:cart.lineDiscounts[items.length],price:product.price,title:product.name,cost:product.cost,
        coverUrl:product.coverUrl,categoryName:product.category.name});
    }
    const {total,shippingFee,discount,coupon,shippingDiscount}=cart;
    number(total, 0, 2147483647, 'tổng đơn hàng');
    const method=oneOf(req.body.method||'COD',methods());
    if(method!=='COD'&&total<10000)fail(400,'Thanh toán trực tuyến từ 10.000 đồng.');
    const order = await tx.order.create({ data: { method,userId, requestId, recipient, address, phone, note, total,shippingFee,discount,coupon,shippingDiscount,
        history:{create:{actor:identity(req.user),status:'pending',payment:'unpaid',note:'Đặt hàng'}},
        items: { create: items } }, include: withLines });
    await tx.movement.createMany({data:cart.items.map(i=>({productId:i.productId,before:i.product.stock,
      delta:-i.quantity,after:i.product.stock-i.quantity,kind:'sale',reason:'Đặt hàng',actor:identity(req.user),orderId:order.id}))});
    await record(tx, req, { id: randomUUID(), type: 'purchase', orderId: order.id });
    if(method==='COD')await lifecycle(tx,order,'payment_started',order.id);
    await tx.cartItem.deleteMany({ where: { userId,productId:{in:items.map(i=>i.productId)} } });
    return order;
  }, { timeout: 15000 });
}
export async function transition(req, status, manage = false) {
  const id = req.params.id;
  return db.$transaction(async tx => {
    await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id"=${id} FOR UPDATE`;
    const order = await tx.order.findUnique({ where: { id }, include: withLines });
    if (!order || (!manage && order.userId !== req.user.id)) fail(404, 'Không tìm thấy đơn.');
    if (manage && req.body.expectedRevision !== undefined && req.body.expectedRevision !== order.revision)
      fail(409, 'Đơn vừa được cập nhật. Vui lòng xem lại trước khi xác nhận.');
    status ??= order.status;
    const allowed = {
      pending:['confirmed','cancelled'], confirmed:['preparing','cancelled'],
      preparing:['shipping','cancelled'], shipping:['delivered','returned'], delivered:['completed','returned'], completed:['returned']
    };
    const changed=status!==order.status;
    if (changed && ((!manage && order.status!=='pending') || !allowed[order.status]?.includes(status)))
      fail(409,'Chuyển trạng thái không hợp lệ.');
    if(req.expiry && (!['unpaid','processing','pending','failed'].includes(order.payment)||order.status!=='pending'))return order;
    if(order.method!=='COD'){
      if(req.body.payment && req.body.payment!==order.payment)fail(409,'Cần xác minh với cổng thanh toán.');
      if(changed&&status!=='cancelled'&&order.payment!=='paid')fail(409,'Chưa nhận được thanh toán.');
    }
    const data={status};
    if(manage) {
      for(const key of ['carrier','tracking']) if(req.body[key]!==undefined) data[key]=optional(req.body[key],'vận chuyển');
      if(req.body.payment && order.method==='COD') data.payment=oneOf(req.body.payment,['paid','unpaid','refunded']);
    }
    const reverse=['cancelled','returned'].includes(status);
    if(changed && status==='completed') data.payment='paid';
    if (changed && reverse && order.payment === 'paid') data.payment = 'refund_pending';
    if(changed&&reverse&&order.method!=='COD'&&order.payment!=='paid'){
      data.payment=req.expiry?'expired':'cancelled';
      await tx.paymentAttempt.updateMany({where:{payment:{orderId:id},status:{in:['pending','processing']}},data:{status:data.payment}});
    }
    const payment=data.payment||order.payment;
    if((payment==='refunded' && (!reverse || !['refund_pending','refunded'].includes(order.payment))) || (payment==='paid' && reverse) ||
       (payment==='unpaid' && order.payment!=='unpaid')) fail(409,'Trạng thái thanh toán không hợp lệ.');
    if(Object.keys(data).every(key=>order[key]===data[key])) return order;
    data.revision = { increment: 1 };
    const reason=manage && reverse && changed ? string(req.body.reason,'lý do hủy hoặc hoàn',500) : '';
    if(changed && reverse) {
      for(const item of order.items) {
        const book=await tx.product.update({where:{id:item.productId},data:{stock:{increment:item.quantity}}});
        await movement(tx,req.user,item.productId,book.stock-item.quantity,item.quantity,'return',reason||'Khách hủy đơn',id);
      }
    }
    const note=[payment==='refunded'?'Xác nhận đã hoàn tiền':reason, data.carrier,data.tracking].filter(Boolean).join(' · ') || (changed?'Chuyển trạng thái':'Cập nhật đơn');
    if(manage) await audit(tx,req.user,'Cập nhật đơn',order.code||id);
    data.history={create:{actor:identity(req.user),status,payment,note}};
    if(changed && reverse)await lifecycle(tx,order,'cancel_order',id);
    if(payment!==order.payment && ['paid','refunded'].includes(payment))await lifecycle(tx,order,payment==='paid'?'payment_success':'refund',id);
    return tx.order.update({where:{id},data,include:withLines});
  },{timeout:15000});
}
