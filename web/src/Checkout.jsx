import { Methods,pay } from './Payment.jsx';
import { track } from './tracking.js';
import React, { useEffect, useState } from 'react';
import { AddressForm, DeliveryText, draftAddress, formattedAddress } from './AddressForm.jsx';
import { availability, EmptyCart, Totals, Coupon, useCart } from './Cart.jsx';
import { api, fallbackCover, money, Result, useAction, useLoad } from './ui.jsx';

function differences(previous, next) {
  const changes = [];
  for (const line of previous.items) {
    const old = line.product, match = next.items.find(i => i.productId === old.id);
    if (!match) { changes.push(old.name + ' đã được xóa khỏi giỏ.'); continue; }
    const p = match.product, fields = [];
    if (old.visible && p.visible && old.price !== p.price) fields.push('giá ' + money(old.price) + ' → ' + money(p.price));
    if (old.visible && p.visible && old.stock !== p.stock) fields.push('tồn kho ' + old.stock + ' → ' + p.stock);
    if (line.quantity !== match.quantity) fields.push('số lượng ' + line.quantity + ' → ' + match.quantity);
    if (old.visible !== p.visible) fields.push(p.visible ? 'đã bán trở lại' : 'đã ngừng bán');
    if (fields.length) changes.push(old.name + ' · ' + fields.join(', '));
  }
  for (const line of next.items) if (!previous.items.some(i => i.productId === line.productId))
    changes.push('Đã thêm ' + line.product.name + ' × ' + line.quantity);
  return changes;
}
function Confirmation({ order }) {
  return <section className="panel"><h2>Đặt hàng thành công</h2><p>Mã đơn · {order.code||order.id}</p>
    <DeliveryText row={order}/><p>Tổng COD · <strong>{money(order.total)}</strong></p>
    <a className="button" href={'/don/'+order.id}>Xem đơn hàng</a></section>;
}
function CheckoutForm({ user, initialCart, addresses, directory, changed }) {
  const [method,setMethod]=useState('COD');
  const draftKey = 'delivery-'+user.id, requestKey = 'checkout-'+user.id;
  const [stored] = useState(() => {
    try { return JSON.parse(sessionStorage.getItem(draftKey)) || {}; } catch { return {}; }
  });
  const initial = stored.id === undefined ? addresses.find(r => r.isDefault) : addresses.find(r => r.id === stored.id);
  const [id, setId] = useState(initial?.id || '');
  const [draft, setDraft] = useState(stored.draft || draftAddress(user, initial));
  const [save, setSave] = useState(stored.save || false), [order, setOrder] = useState(null);
  const [cart, setCart] = useState(initialCart), [changes, setChanges] = useState([]);
  const [rows, setRows] = useState(addresses), action = useAction();
  const selected = rows.find(row => row.id === id), editing = !selected?.current;
  useEffect(() => {
    if (order) sessionStorage.removeItem(draftKey);
    else sessionStorage.setItem(draftKey, JSON.stringify({ id, draft, save }));
  }, [id, draft, save, order, draftKey]);
  useEffect(()=>{track('checkout')},[]);
  function choose(next, options = rows) {
    setId(next); setDraft(draftAddress(user, options.find(row => row.id === next))); setSave(false);
  }
  async function submit() {
    const requestId = sessionStorage.getItem(requestKey) || crypto.randomUUID();
    sessionStorage.setItem(requestKey, requestId);
    try {
      const result = await api('/orders','POST',{ requestId,method, quote: cart.quote,coupon:cart.coupon, addressId: id || undefined,
        reviewedAddress: selected && JSON.stringify([selected.recipient, selected.phone, selected.address, selected.note]),
        delivery: editing ? draft : undefined, saveAddress: editing && save });
      if(result.method!=='COD'){
        sessionStorage.removeItem(requestKey);sessionStorage.removeItem(draftKey);sessionStorage.removeItem('coupon-'+user.id);
        try{await pay(result.id)}catch{location.assign('/giao-dich/'+result.id)}
        return;
      }
      setOrder(result); sessionStorage.removeItem('coupon-'+user.id); sessionStorage.removeItem(requestKey); changed();
    } catch (e) {
      if (e.cart) { setChanges(differences(cart, e.cart)); setCart(e.cart); changed(); }
      else if (selected && [404,409].includes(e.status)) {
        const latest = await api('/addresses');
        setRows(latest);
        const exists = latest.some(r => r.id === id);
        if (editing && !exists) setId('');
        else if (!editing) choose(exists ? id : '', latest);
      }
      throw e;
    }
  }
  if (order) return <Confirmation order={order}/>;
  if (!cart.items.length) return <EmptyCart/>;
  const recipient = editing ? { ...draft, address: formattedAddress(draft, directory.provinces) } : selected;
  return <form className="checkout-grid" onSubmit={e => { e.preventDefault(); action.run(submit); }}>
    <section className="delivery"><h2>Địa chỉ giao hàng</h2>
      <label>Chọn địa chỉ<select aria-label="Chọn địa chỉ" value={id} onChange={e => choose(e.target.value)}>
        {rows.map(row => <option key={row.id} value={row.id}>{row.isDefault ? 'Mặc định · ' : ''}{row.recipient} · {row.address}</option>)}
        <option value="">Thêm địa chỉ mới</option></select></label>
      {editing && <><AddressForm key={id} directory={directory} draft={draft} setDraft={setDraft} original={selected}/>
        <label className="check-line"><input type="checkbox" checked={save} onChange={e => setSave(e.target.checked)}/>Lưu vào sổ địa chỉ</label></>}
      <h2>Người nhận hàng</h2><DeliveryText row={recipient}/>
    </section>
    <aside className="order-summary checkout-summary"><h2>Đơn hàng của bạn</h2>
      <div className="checkout-lines" role="region" aria-label="Sách trong đơn" tabIndex={0}>
        <ul className="list">{cart.items.map(i => <li key={i.productId}>{i.product.coverUrl&&<img className="receipt-cover" src={i.product.coverUrl} loading="lazy" alt={i.product.name} onError={fallbackCover}/>}<strong>{i.product.name}</strong>
          {i.product.visible&&<div>{i.quantity} × {money(i.product.price)} · {money(i.quantity*i.product.price)}</div>}
          {availability(i) && <p className="problem">{availability(i)}</p>}</li>)}</ul>
        {changes.length > 0 && <div className="problem" role="alert"><strong>Thay đổi cần xác nhận</strong>
          <ul>{changes.map(s => <li key={s}>{s}</li>)}</ul></div>}
      </div>
      <Coupon user={user} cart={cart} update={setCart}/><Totals cart={cart}/><Methods value={method} set={setMethod}/>
      <button disabled={action.busy || cart.items.some(availability)}>{action.busy ? 'Đang đặt hàng…' :
        changes.length ? 'Xác nhận đặt hàng với thay đổi trên' : method==='COD'?'Xác nhận đặt hàng':'Thanh toán '+money(cart.total)}</button>
      <p role="status">{action.message}</p></aside></form>;
}
export default function Checkout({ user, changed }) {
  const cart = useCart(user), addresses = useLoad('/addresses'), directory = useLoad('/address-directory');
  const key = 'checkout-'+user.id;
  const [pending] = useState(() => sessionStorage.getItem(key));
  return <section className="checkout"><a className="checkout-back" href="/gio-hang">← Quay lại giỏ hàng</a><h1>Thanh toán</h1>
    <Result state={cart}>{c => {
      const form = !c.items.length ? <EmptyCart/> : <Result state={addresses} empty={null}>{rows =>
        <Result state={directory}>{d => <CheckoutForm user={user} initialCart={c} addresses={rows} directory={d} changed={changed}/>}</Result>}</Result>;
      return pending ? <RecoveredOrder requestId={pending} storageKey={key}>{form}</RecoveredOrder> : form;
    }}</Result></section>;
}
function RecoveredOrder({ requestId, storageKey, children }) {
  const state = useLoad('/orders/request/'+encodeURIComponent(requestId));
  useEffect(() => {
    if (state.data?.order) {
      sessionStorage.removeItem(storageKey);
      sessionStorage.removeItem('delivery-'+state.data.order.userId);
    }
  }, [state.data, storageKey]);
  return <Result state={state}>{({ order }) => order ? order.method==='COD'? <Confirmation order={order}/>:<a href={'/giao-dich/'+order.id}>Kiểm tra thanh toán</a> : children}</Result>;
}
