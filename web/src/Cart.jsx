import {Picks} from './Store.jsx';
import React, { useState } from 'react';
import { api, Cover, money, Result, useAction, useLoad } from './ui.jsx';

export function availability({ product, quantity }) {
  if (!product.visible) return 'Sách đã ngừng bán. Hãy xóa sách khỏi giỏ.';
  if (!product.stock) return 'Sách đã hết hàng. Hãy xóa sách để tiếp tục.';
  if (quantity > product.stock) return 'Chỉ còn ' + product.stock + ' cuốn. Hãy giảm số lượng.';
  return '';
}
export function EmptyCart() {
  return <div className="notice">Giỏ hàng đang trống. <a href="/danh-muc-sach">Khám phá tủ sách</a></div>;
}
export function Totals({ cart }) {
  return <dl className="totals"><div><dt>Tiền sách</dt><dd>{cart.subtotal == null ? 'Chưa có dữ liệu' : money(cart.subtotal)}</dd></div>
    <div><dt>Phí giao hàng</dt><dd>{money(cart.shippingFee)}</dd></div>
    {cart.discount > 0 && <div><dt>Giảm giá</dt><dd>−{money(cart.discount)}</dd></div>}
    <div className="grand-total"><dt>Tổng cộng</dt><dd>{money(cart.total)}</dd></div></dl>;
}
export function Coupon({user,cart,update}){
  const action=useAction(),key='coupon-'+user.id;
  const [code,set]=useState(cart.coupon||'');
  function apply(value){
    action.run(async()=>{
      const result=await api('/cart?'+new URLSearchParams({coupon:value}));
      if(value)sessionStorage.setItem(key,result.coupon);else sessionStorage.removeItem(key);
      update(result);set(result.coupon||'');
      return value?'Đã áp dụng '+result.coupon:'Đã bỏ mã.';
    });
  }
  return <div className="coupon-field">
    <label>Mã giảm giá<input value={cart.coupon||code} disabled={!!cart.coupon||action.busy} maxLength={40}
      onChange={e=>set(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();apply(code)}}}/></label>
    <button type="button" className="secondary" disabled={action.busy||(!cart.coupon&&!code.trim())}
      onClick={()=>apply(cart.coupon?'':code)}>{cart.coupon?'Bỏ mã':'Áp dụng'}</button>
    {action.message&&<small role="status">{action.message}</small>}
  </div>
}
export function useCart(user){
  const key='coupon-'+user.id;
  const [code,set]=useState(()=>sessionStorage.getItem(key)||'');
  const state=useLoad('/cart?'+new URLSearchParams({coupon:code}));
  React.useEffect(()=>{
    if(state.error&&code){sessionStorage.removeItem(key);set('')}
  },[state.error,code]);
  return state;
}
export default function Cart({ user, changed }) {
  const cart = useCart(user), [busy, setBusy] = useState(false), [error, setError] = useState({});
  async function change(productId, quantity) {
    setBusy(true); setError({});
    try {
      const path = '/cart/' + encodeURIComponent(productId);
      cart.setData(await api(path, quantity === null ? 'DELETE' : 'PUT', quantity === null ? undefined : { quantity }));
      if(sessionStorage.getItem('coupon-'+user.id))cart.setData(await api('/cart?coupon='+encodeURIComponent(sessionStorage.getItem('coupon-'+user.id))));
      sessionStorage.removeItem('checkout-'+user.id);
      changed();
    } catch (e) {
      let message = e.message;
      try { cart.setData(await api('/cart')); changed(); }
      catch { message += ' Chưa kết nối lại được. Đang hiển thị số lượng đã tải gần nhất.'; }
      setError({ productId, message });
    } finally { setBusy(false); }
  }
  return <section className="checkout"><h1>Giỏ hàng</h1>
    <Result state={cart}>{c => !c.items.length ? <EmptyCart/> : <div className="checkout-grid">
      <ul className="cart-books">{c.items.map(line => {
        const p = line.product, issue = availability(line);
        return <li className="cart-line" key={p.id}>
          <div className="cart-product">{p.visible?<><Cover book={p}/><div><a href={'/sach/'+encodeURIComponent(p.id)}>{p.name}</a>
            <small>{p.author}</small><span>{money(p.price)} / cuốn</span></div></>:<strong>{p.name}</strong>}</div>
          <div className="cart-controls"><div className="stepper" aria-label={'Số lượng '+p.name}>
            <button aria-label={'Giảm số lượng '+p.name} disabled={busy || line.quantity <= 1 || !p.visible || !p.stock}
              onClick={() => change(p.id, Math.min(p.stock, line.quantity-1))}>−</button>
            <output>{line.quantity}</output>
            <button aria-label={'Tăng số lượng '+p.name} disabled={busy || !p.visible || line.quantity >= Math.min(999,p.stock)}
              onClick={() => change(p.id, line.quantity+1)}>+</button></div>
            <strong>{p.visible?money(p.price*line.quantity):'—'}</strong>
            <button className="text-button" disabled={busy} onClick={() => change(p.id,null)}>Xóa</button></div>
          {issue && <p role="status" className="problem">{issue}</p>}
          {error.productId === p.id && <p role="alert" className="problem">{error.message}</p>}
        </li>;
      })}</ul>
      <aside className="order-summary"><h2>Tóm tắt đơn hàng</h2><Coupon cart={c} user={user} update={cart.setData}/><Totals cart={c}/>
        {c.items.some(availability) || busy ? <button disabled>Tiến hành thanh toán</button> :
          <a className="button" href="/thanh-toan">Tiến hành thanh toán</a>}</aside>
    </div>}</Result>{cart.data?.items.length>0&&<><Picks revision={cart.data.quote} source="frequently-bought-together" title="Thường được mua cùng"/><Picks revision={cart.data.quote} source="cart" title="Gợi ý mua thêm"/></>}</section>;
}
