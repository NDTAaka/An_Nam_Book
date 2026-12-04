import React, { useState } from 'react';
import { api, Cover, date, Field, go, money, Result, statuses, useAction, useLoad } from './ui.jsx';


function CartLine({ line, refresh }) {
  const [qty,setQty]=useState(line.quantity), action=useAction(), p=line.product;
  async function change(method) {
    await api('/cart/'+encodeURIComponent(p.id),method,method==='PUT'?{quantity:Number(qty)}:undefined);
    refresh();
  }
  return <li className="cart-line">
    <div className="cart-product"><Cover book={p}/><div>
      <a href={'/sach/'+encodeURIComponent(p.id)}>{p.name}</a><small>{p.author}</small>
      <span>{money(p.price)} / cuốn</span></div></div>
    <div className="line-summary">Số lượng <b>{line.quantity}</b></div>
    <details><summary>Chỉnh sửa giỏ hàng</summary>
      <form className="row" onSubmit={e=>{e.preventDefault();action.run(()=>change('PUT'));}}>
        <Field label="Số lượng" type="number" min="1" max="999" required value={qty} onChange={e=>setQty(e.target.value)}/>
        <button disabled={action.busy}>Cập nhật</button>
        <button type="button" className="secondary" disabled={action.busy} onClick={()=>action.run(()=>change('DELETE'))}>Xóa</button>
      </form><span role="status">{action.message}</span></details>
  </li>;
}
export function Cart({user,changed}) {
  const cart=useLoad('/cart'), action=useAction(), tokenKey='checkout-'+user.id;
  function refresh() { sessionStorage.removeItem(tokenKey);cart.retry();changed(); }
  async function submit(data) {
    const requestId=sessionStorage.getItem(tokenKey)||crypto.randomUUID();
    sessionStorage.setItem(tokenKey,requestId);
    const order=await api('/orders','POST',{...data,requestId});
    sessionStorage.removeItem(tokenKey);changed();go('/don/'+order.id);
  }
  const first=cart.data?.items[0];
  return <div className="checkout">
    <a className="back-link" href={first?'/sach/'+encodeURIComponent(first.productId):'/danh-muc-sach'}>←　{first?'Quay lại chi tiết sách':'Quay lại tủ sách'}</a>
    <h1>Thanh toán</h1><Result state={cart}>{c=>c.items.length ? <>
      <p className="checkout-steps">Thông tin giao hàng　　 /　　 Phương thức thanh toán</p>
      <div className="checkout-grid">
        <form className="delivery" onSubmit={e=>{e.preventDefault();const data=Object.fromEntries(new FormData(e.currentTarget));action.run(()=>submit(data));}}>
          <h2>Thông tin người nhận</h2>
          <Field label="Họ và tên" name="recipient" autoComplete="name" placeholder="Nhập họ và tên người nhận" defaultValue={user.name} required/>
          <Field label="Số điện thoại" name="phone" type="tel" autoComplete="tel" placeholder="Nhập số điện thoại" required/>
          <Field label="Email tài khoản" type="email" value={user.email || ''} readOnly/>
          <Field label="Địa chỉ giao hàng" aria-label="Địa chỉ giao sách" name="address" autoComplete="street-address" placeholder="Số nhà, đường, phường / xã, tỉnh / thành phố" required/>
          <h3>Phương thức thanh toán</h3><p>◉　Thanh toán khi nhận hàng (COD)</p>
          <button disabled={action.busy}>Xác nhận đặt hàng</button><p role="status">{action.message}</p>
        </form>
        <aside className="order-summary"><h2>Đơn hàng của bạn</h2>
          <ul>{c.items.map(line=><CartLine key={line.productId} line={line} refresh={refresh}/>)}</ul>
          <h3 className="total">Tổng cộng (VND)<strong>{money(c.total)}</strong></h3>
          <small>Đơn hàng được giữ nguyên số lượng bạn đã chọn.</small>
        </aside>
      </div></> : <p className="notice">Giỏ hàng đang trống. <a href="/danh-muc-sach">Chọn sách</a></p>}</Result>
  </div>;
}
export function Orders({ admin = false }) {
  const orders = useLoad(admin ? '/admin/orders' : '/orders');
  return <>
      <h1>{admin?'Quản lý đơn hàng':'Đơn hàng của tôi'}</h1>
      <Result state={orders} empty="Chưa có đơn hàng.">
        {rows=><ul className="list">
          {rows.map(o=><li key={o.id}><a href={'/don/'+o.id}>{o.id}</a> · {date(o.createdAt)} · {statuses[o.status]} · {money(o.total)}</li>)}
        </ul>}
      </Result>
    </>;
}
export function Order({ id, user }) {
  const order = useLoad('/orders/' + encodeURIComponent(id)),
    action = useAction();

  function setStatus(status) {
    action.run(async () => {
      if (status === 'cancelled') await api('/orders/' + id + '/cancel', 'POST');
      else await api('/admin/orders/' + id, 'PATCH', { status });
      order.retry();
    });
  }
  return <Result state={order}>
      {o=><section className="panel">
        <h1>Chi tiết đơn hàng</h1>
        <p>{o.id} · {date(o.createdAt)}</p>
        <strong>{statuses[o.status]}</strong>
        <p>{o.recipient} · {o.phone} · {o.address}</p>
        <ul>{o.items.map(i=><li key={i.productId}>{i.title} · {i.quantity} × {money(i.price)}</li>)}</ul>
        <h2>COD · {money(o.total)}</h2>
        <div className="row">
          {o.status==='pending'&&<button disabled={action.busy} onClick={()=>setStatus('cancelled')}>Hủy đơn</button>}
          {user.role==='admin'&&['pending','confirmed'].includes(o.status)&&<button disabled={action.busy} onClick={()=>setStatus(o.status==='pending'?'confirmed':'completed')}>
            {o.status==='pending'?'Xác nhận đơn':'Hoàn thành đơn'}
          </button>}
        </div>
        <p role="status">{action.message}</p>
      </section>}
    </Result>;
}
