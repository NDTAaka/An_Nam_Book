import { go } from './router.js';
import { createLucideIcon, Heart } from 'lucide-react';
import { FavoriteButton } from './Favorites.jsx';
import { track } from './tracking.js';
import React, { useEffect, useRef, useState } from 'react';
const vnd = new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' });
export const money = n => Number.isFinite(n) ? vnd.format(n) : '—';
export const date = n => new Date(n).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
export const payment = { pending:'Chờ xác minh',processing:'Đang xử lý',failed:'Thanh toán thất bại',expired:'Hết hạn',cancelled:'Đã hủy',partially_refunded:'Đã hoàn một phần',review:'Cần đối soát', paid: 'Đã thanh toán', unpaid: 'Chưa thanh toán', refund_pending: 'Chờ hoàn tiền', refunded: 'Đã hoàn tiền' };
export const statuses = { pending: 'Chờ xác nhận', confirmed: 'Đã xác nhận', preparing:'Đang chuẩn bị hàng', shipping:'Đang giao hàng', delivered:'Đã giao hàng', returned:'Hoàn trả', completed: 'Hoàn thành', cancelled: 'Đã hủy' };
export { go };
export async function api(path, method = 'GET', body) {
  let res;
  try { res = await fetch('/api' + path, { method, credentials: 'same-origin', headers: { 'X-An-Nam-Request': '1',
      ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal
        .timeout(20000) }); } catch { throw Error('Không thể kết nối với máy chủ. Vui lòng thử lại.'); }
  const data = await res.json().catch(() => null);
  if (res.status === 401 && path.startsWith('/admin/')) window.dispatchEvent(new Event('admin-expired'));
  if (!res.ok || data === null) throw Object.assign(Error(data?.error || 'Máy chủ chưa sẵn sàng.'), { cart: data?.cart, status: res.status, retryAfter: data?.retryAfter });
  return data;
}
export function useLoad(path, revision = 0) {
  const [state, set] = useState({}), [attempt, setAttempt] = useState(0);
  const key = JSON.stringify([path, revision, attempt]);
  useEffect(() => {
    if(!path)return;
    let active = true;
    api(path).then(data => { if (active) set({ key, data }); }, error => { if (active) set({ key, error: error.message }); });
    return () => { active = false; };
  }, [key]);
  return { ...(state.key === key ? state : {}), setData: data => set({ key, data }), retry: () => setAttempt(n => n + 1) };
}
export function Result({ state, children, empty = 'Chưa có dữ liệu.' }) {
  if (state.error) return <div className="notice" role="alert">
      {state.error}
      <button type="button" onClick={state.retry}>Thử lại</button>
    </div>;
  if (state.data === undefined) return <p role="status">Đang tải…</p>;
  if (empty !== null && Array.isArray(state.data) && !state.data.length) return <p className="notice">{empty}</p>;
  return children(state.data);
}
export function useAction() {
  const [busy, setBusy] = useState(false), [message, setMessage] = useState('');
  async function run(fn) { if (busy) return;
    setBusy(true);
    setMessage(''); try { setMessage(await fn() || ''); } catch (e) { setMessage(e.message); } finally { setBusy(false); } }
  return { busy, message, run };
}
export function Field({ label, ...props }) { return <label>
    {label}
    <input {...props}/>
  </label>; }

export function categoryArt(categoryId) {
  const artwork = { 'van-hoc':'literature', 'cong-nghe':'economics', 'lich-su':'history',
    'tu-nhien':'mind', 'doi-song':'arts', 'thieu-nhi':'children' };
  const groups = [
    [/thieu-nhi|nuoi-day-con|giao-duc|truyen-tranh/, 'children'],
    [/kinh-|marketing|tai-chinh|cong-nghe-thong-tin/, 'economics'],
    [/chinh-tri|tieu-su|lich-su/, 'history'],
    [/nghe-thuat|vien-tuong|nau-an/, 'arts'],
    [/khoa-hoc|tam-ly|ky-nang|phat-trien|suc-khoe|triet-hoc/, 'mind'],
  ];
  const group = groups.find(([pattern]) => pattern.test(categoryId));
  return '/art/' + (artwork[categoryId] || group?.[1] || 'literature') + '.png';
}
export function fallbackCover(event) {
  const img = event.currentTarget;
  if (img.getAttribute('src') !== '/art/literature.png') img.src = '/art/literature.png';
  else img.hidden = true;
}
export function Cover({ book }) {
  if (book.coverUrl) return <img className="cover printed-cover" loading="lazy" decoding="async" src={book.coverUrl} alt={book.name} onError={fallbackCover}/>;
  return <div className={'cover tone-'+book.categoryId} aria-hidden="true">
    <span>{book.author}</span><strong>{book.name}</strong>
    <img className="jacket-art" src={categoryArt(book.categoryId)} alt="" loading="lazy"/>
    <small>{book.category?.name || 'An Nam Sách'}</small>
  </div>;
}
export function recordSearchClick(productId) {
  track('search_click',{productId});
}
function Discount({ book }) {
  return <>
    {book.listPrice > book.price && <del>{money(book.listPrice)}</del>}
    {book.discountPercent > 0 && <small>−{book.discountPercent}%</small>}
  </>;
}
export function Price({ book, detail = false }) {
  if (!(book.price > 0)) return <span>Chưa có giá bán</span>;
  return <span className="price-line">
    <strong className={detail ? 'detail-price' : 'book-price'}>{money(book.price)}</strong>
    <Discount book={book}/>
  </span>;
}

const ShoppingBagPlus = createLucideIcon('ShoppingBagPlus', [
  ['path', { d: 'M8 9V6a4 4 0 0 1 8 0v3', key: 'handle' }],
  ['path', { d: 'M4.2 7h15.6L21 19.7a2.1 2.1 0 0 1-2.1 2.3H5.1A2.1 2.1 0 0 1 3 19.7Z', key: 'bag' }],
  ['path', { d: 'M9 14.5h6m-3-3v6', key: 'plus' }],
]);

export const BookActions = React.createContext({});
export function Book({ book, onClick, rank, onFavoriteChange }) {
  const { user, changed } = React.useContext(BookActions);
  const action = useAction(), request = useRef();
  const login = '/dang-nhap?' + new URLSearchParams({next:location.pathname+location.search});
  const cartLabel = book.stock ? 'Thêm vào giỏ hàng' : 'Hết hàng';
  const add = () => action.run(async () => {
    if (!user) return go(login);
    request.current ??= crypto.randomUUID();
    await api('/cart/'+encodeURIComponent(book.id),'POST',{quantity:1,eventId:request.current});
    request.current = null;
    sessionStorage.removeItem('checkout-'+user.id);
    changed();
    return 'Đã thêm vào giỏ.';
  });
  const link = { href: '/sach/'+encodeURIComponent(book.id), onClick,
    onAuxClick: event => { if (event.button === 1) onClick?.(event); } };
  return <div className="book-tile"><a className="book-card" {...link}>
    <div className="book-display"><Cover book={book}/>{rank && <span className="rank">{String(rank).padStart(2,'0')}</span>}</div>
    <small className="category-label">{book.category?.name || book.categoryId}</small>
    <strong className="book-title">{book.name}</strong><span className="meta">{book.author}</span>
  </a>
    <div className="tile-tools">
      <a className="book-price" {...link} tabIndex={-1}>{book.price > 0 ? money(book.price) : 'Chưa có giá bán'}</a>
      <div className="tile-actions">
        {user ? <FavoriteButton id={book.id} compact name={book.name} onChange={onFavoriteChange}/> :
          <a className="favorite" title="Yêu thích" aria-label={'Yêu thích '+book.name} href={login}>
            <Heart size={20} strokeWidth={1.5} aria-hidden="true"/>
          </a>}
        <button type="button" disabled={action.busy || !book.stock || !(book.price > 0)} onClick={add}
          title={cartLabel} aria-label={cartLabel+' '+book.name}>
          <ShoppingBagPlus size={20} strokeWidth={1.5} aria-hidden="true"/>
        </button>
        {action.message && <small role="status">{action.message}</small>}
      </div>
    </div>
    <div className="tile-pricing">
      <span className="price-line">{book.price > 0 && <Discount book={book}/>}</span>
      <small className="tile-stock">{book.stock > 0 ? 'Còn '+book.stock : 'Hết hàng'}</small>
    </div>
    {book.reason && <small className="reason">{book.reason}</small>}
  </div>;
}
export function QuickView({ book, close }) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return <dialog ref={ref} className="quick-view" aria-labelledby="quick-title" onCancel={close}
    onClick={e=>{if(e.target===ref.current) {
      const r=ref.current.getBoundingClientRect();
      if(e.clientX<r.left || e.clientX>r.right || e.clientY<r.top || e.clientY>r.bottom) close();
    }}}>
    <div className="quick-heading"><h2 id="quick-title">Sách dành cho bạn</h2><button aria-label="Đóng" onClick={close}>×</button></div>
    <Book book={book} onClick={close}/><button className="text-button" onClick={close}>←　Tiếp tục khám phá</button>
  </dialog>;
}
