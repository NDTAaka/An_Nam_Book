import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

export async function accountChecks(db, buyer, other, success) {
  const userId = (await success(buyer('/session'))).user.id;
  const data = { recipient:'Bạn đọc', phone:'0900000000', detail:'Bản Suối', note:'Gọi khi tới',
    provinceCode:'01', wardCode:'00004' };
  assert.equal((await buyer('/addresses','POST',{ ...data, provinceCode:'04' })).status, 400);
  const [a,b] = await Promise.all([1,2].map(i => success(buyer('/addresses','POST',{...data, detail:data.detail+i}))));
  const list = () => success(buyer('/addresses'));
  assert.equal((await list()).filter(r => r.isDefault).length,1);
  const makeDefault = id => success(buyer('/addresses/'+id+'/default','PUT'));
  await Promise.all([makeDefault(a.id),makeDefault(b.id)]);
  const rows = await list();
  const defaults = rows.filter(r => r.isDefault);
  assert.equal(defaults.length,1);
  assert.deepEqual(await success(other('/addresses')),[]);
  for (const [suffix,method] of [['','PUT'],['/default','PUT'],['','DELETE']])
    assert.equal((await other('/addresses/'+a.id+suffix,method,data)).status,404);
  assert.equal((await other('/orders','POST',{requestId:randomUUID(),addressId:a.id})).status,404);
  await success(buyer('/addresses/'+defaults[0].id,'DELETE'));
  assert.ok((await list())[0].isDefault);

  const legacy = await db.address.create({data:{userId,recipient:data.recipient,phone:data.phone,
    address:'Thôn Đồng, xã Đông Hội, huyện Đông Anh, Hà Nội'}});
  assert.equal((await list()).find(r => r.id === legacy.id).current,false);
  const book = await db.product.create({data:{ id:randomUUID(), name:'Sách kiểm thử địa chỉ', author:'An Nam',
    price:20000, stock:5, categoryId:'van-hoc', description:'Kiểm thử' }});
  const path = '/cart/'+book.id;
  for (const quantity of [0,1.5,-1]) assert.equal((await buyer(path,'POST',{quantity,eventId:randomUUID()})).status,400);
  const before = await success(buyer(path,'POST',{quantity:2,eventId:randomUUID()}));
  const request = {requestId:randomUUID(),addressId:legacy.id,quote:before.quote,saveAddress:true};
  assert.equal((await buyer('/orders','POST',request)).status,400);
  request.delivery = data;
  for (const update of [{ visible:false },{ visible:true, stock:0 },{ stock:1 },{ stock:4, price:23000 }]) {
    await db.product.update({where:{id:book.id},data:update});
    const result = await buyer('/orders','POST',request);
    assert.equal(result.status,409);
    const row = result.data.cart.items.find(i => i.productId === book.id);
    for (const [key,value] of Object.entries(update)) assert.equal(row.product[key],value);
    assert.equal(await db.order.count({where:{userId,requestId:request.requestId}}),0);
    assert.equal(row.quantity,2);
    if (row.product.stock < 2 || !row.product.visible)
      assert.equal((await buyer(path,'PUT',{quantity:2})).status,409);
    request.quote = result.data.cart.quote;
  }
  const [order,retry] = await Promise.all([0,1].map(() => success(buyer('/orders','POST',request))));
  assert.equal(order.id,retry.id);
  assert.equal(order.total,46000);
  assert.equal(order.items[0].price,23000);
  assert.equal(order.address,'Bản Suối, Phường Ba Đình, Thành phố Hà Nội');
  assert.equal(order.note,data.note);
  assert.equal((await list()).find(r => r.id === legacy.id).current,true);
  assert.equal((await db.product.findUniqueOrThrow({where:{id:book.id}})).stock,2);
  assert.equal(await db.event.count({where:{orderId:order.id,type:'purchase'}}),1);
  assert.equal((await success(buyer('/cart'))).items.length,0);
  assert.equal((await success(other('/orders/request/'+request.requestId))).order,null);
  assert.equal((await other('/orders/'+order.id)).status,404);
  console.log('PASS PostgreSQL · địa chỉ cũ, mã sai tỉnh, mặc định đồng thời, quyền sở hữu, sách ẩn/hết/thiếu, đổi giá, hai POST đồng thời và một purchase.');
}
