import React from 'react';
import { api, date, money, Result, statuses, useAction, useLoad } from './ui.jsx';

export function Orders({ admin = false, embedded = false }) {
  const orders = useLoad(admin ? '/admin/orders' : '/orders');
  return <>
      {embedded ? <h2>Đơn mua</h2> : <h1>{admin?'Quản lý đơn hàng':'Đơn hàng của tôi'}</h1>}
      <Result state={orders} empty="Chưa có đơn hàng.">
        {rows=><ul className="list">
          {rows.map(o=><li key={o.id}><a href={'/don/'+o.id+(admin?'?quan-tri=1':'')}>{o.id}</a> · {date(o.createdAt)} · {statuses[o.status]} · {money(o.total)}</li>)}
        </ul>}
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
        <p>{o.id} · {date(o.createdAt)}</p>
        <strong>{statuses[o.status]}</strong>
        <p>{o.recipient} · {o.phone} · {o.address}</p>{o.note && <p>Ghi chú · {o.note}</p>}
        <ul>{o.items.map(i=><li key={i.productId}>{i.title} · {i.quantity} × {money(i.price)}</li>)}</ul>
        <h2>COD · {money(o.total)}</h2>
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
