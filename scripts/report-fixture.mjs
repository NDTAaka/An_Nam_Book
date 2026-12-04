// Chỉ được gọi từ integration.mjs trên database thử mới.
export async function seedReportCase(db) {
  const date = minute => new Date(Date.UTC(2000, 0, 1, 16, 59 + minute));
  const rows = [];
  for (let n = 0; n < 10; n++) {
    const base = {sessionId:'report-session-'+n, userId:'reader-0', productId:'S001'};
    rows.push({...base,id:'view-'+n,at:date(0),type:'view_product'});
    if (n < 4) rows.push({...base,id:'add-'+n,at:date(1),type:'add_to_cart'});
    if (n < 2) {
      const orderId='report-order-'+n;
      await db.order.create({data:{
        id:orderId,requestId:orderId,userId:'reader-0',recipient:'Bộ thử',address:'Địa chỉ thử',phone:'0900000000',total:80000,createdAt:date(2),
        items:{create:[{productId:'S001',quantity:1,price:80000,title:'Sách thử'}]}
      }});
      rows.push({id:'purchase-'+n,at:date(2),type:'purchase',orderId,sessionId:base.sessionId,userId:'reader-0'});
    }
  }
  for (let n=0; n<20; n++){
    const common={sessionId:'imp-session-'+n,userId:'reader-0',productId:'S003',position:1,version:'popular-v1'};
    rows.push({...common,id:'imp-'+n,at:date(3),type:'impression'});
    if(n<3) for(let click=0;click<2;click++){
      rows.push({...common,id:'click-'+n+'-'+click,at:date(4),type:'click',impressionId:'imp-'+n});
    }
  }
  await db.event.createMany({data:rows.filter(e=>!e.impressionId)});
  await db.event.createMany({data:rows.filter(e=>e.impressionId)});
}
