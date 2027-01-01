import React from 'react';
import { api, fallbackCover, Cover, date, money, payment, Result, statuses, useAction, useLoad } from './ui.jsx';
import { Totals } from './Cart.jsx';

function PurchaseCard({ order }) {
  const { id, items } = order;
  const code = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(id) ? id.slice(0,8).toUpperCase() : id;
  const subtotal = items.length && items.every(i => i.price != null) ? items.reduce((sum,i) => sum+i.price*i.quantity,0) : null;
  return <article className="panel purchase-card">
    <header><div><h3><a href={'/don/'+encodeURIComponent(id)}>Đơn #{order.code||code}</a></h3>
      <time dateTime={order.createdAt}>{date(order.createdAt)}</time></div><strong>{statuses[order.status]} · {payment[order.payment]}</strong></header>
    <ul className="purchased-books">{items.map(item => <li key={item.productId}>
      <Cover book={{ ...item.product, name:item.title, coverUrl:item.coverUrl }}/>
      <div><strong>{item.title}</strong><p>{item.quantity} × {item.price == null ? 'Chưa có đơn giá' : money(item.price)}</p></div>
      <b>{item.price == null ? 'Chưa có thành tiền' : money(item.quantity*item.price)}</b>
    </li>)}</ul>
    <Totals cart={{ subtotal, shippingFee:order.shippingFee ?? 0, discount:order.discount, total:order.total }}/>
  </article>;
}

export function Orders({ admin = false, embedded = false }) {
  const orders = useLoad(admin ? '/admin/orders' : '/orders');
  return <>
      {embedded ? <h2>Đơn mua</h2> : <h1>{admin?'Quản lý đơn hàng':'Đơn hàng của tôi'}</h1>}
      <Result state={orders} empty="Chưa có đơn hàng.">
        {rows=>admin ? <ul className="list">
          {rows.map(o=><li key={o.id}><a href={'/don/'+o.id+'?quan-tri=1'}>{o.id}</a> · {date(o.createdAt)} · {statuses[o.status]} · {money(o.total)}</li>)}
        </ul> : rows.map(order => <PurchaseCard key={order.id} order={order}/>)}
      </Result>
    </>;
}
export function Order({ id, admin }) {
  const order = useLoad((admin?'/admin':'')+'/orders/' + encodeURIComponent(id)),
    action = useAction();

  function setStatus(status) {
    action.run(async () => {
      if (!admin) await api('/orders/' + id + '/cancel', 'POST');
      else await api('/admin/orders/' + id, 'PATCH', { status });
      order.retry();
    });
  }
  return <Result state={order}>
      {o=><section className="panel">
        <h1>Chi tiết đơn hàng</h1>
        <p>{o.code||o.id} · {date(o.createdAt)}</p>
        <strong>{statuses[o.status]}</strong>
        <p>{o.recipient} · {o.phone} · {o.address}</p>{o.note && <p>Ghi chú · {o.note}</p>}
        <ul>{o.items.map(i=><li key={i.productId} className="receipt-line">{i.coverUrl&&<img className="receipt-cover" src={i.coverUrl} loading="lazy" alt={i.title} onError={fallbackCover}/>}{i.title} · {i.quantity} × {money(i.price)}{i.lineDiscount > 0 && ' · Giảm ' + money(i.lineDiscount)}</li>)}</ul>
        <p>{o.carrier} {o.tracking}</p><p>{o.coupon&&'Mã giảm giá · '+o.coupon}</p>
        <Totals cart={{...o,subtotal:o.items.reduce((s,i)=>s+i.quantity*i.price,0)}}/>
        <h2>{o.method} · {money(o.total)}</h2>
        <p>{payment[o.payment]}</p>{o.method!=='COD'&&<a href={'/giao-dich/'+o.id}>Kiểm tra thanh toán</a>}
        {!!o.history?.length && <details>
          <summary>Lịch sử đơn hàng</summary>
          <ol>{o.history.map((h, index) => <li key={index}>{date(h.at)} · {statuses[h.status]} · {payment[h.payment]}</li>)}</ol>
        </details>}
        <div className="row">
          {o.status==='pending'&&<button disabled={action.busy} onClick={()=>setStatus('cancelled')}>Hủy đơn</button>}
          {admin&&['pending','confirmed'].includes(o.status)&&<button disabled={action.busy} onClick={()=>setStatus(o.status==='pending'?'confirmed':'completed')}>
            {o.status==='pending'?'Xác nhận đơn':'Hoàn thành đơn'}
          </button>}
        </div>
        <p role="status">{action.message}</p>
      </section>}
    </Result>;
}
