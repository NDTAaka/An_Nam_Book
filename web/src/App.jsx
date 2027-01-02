import { configure, track } from './tracking.js';
import React, { useEffect, useState } from 'react';
import { api, BookActions, go, Result, useAction, useLoad } from './ui.jsx';
import { Catalog, Detail, FeaturedDetail, Recommendations, ViewHistory } from './Store.jsx';
import { About, Journal, Shop } from './Reading.jsx';
import { Bestsellers, BookListing } from './Shelves.jsx';
import { currentPath, followLink } from './router.js';
import { Order, Orders } from './Orders.jsx';
import {PaymentPage} from './Payment.jsx';
import Cart from './Cart.jsx';
import Account from './Account.jsx';
import Checkout from './Checkout.jsx';
const Admin = React.lazy(()=>import('./admin/Layout.jsx'));
import Login from './Login.jsx';
import Health from './Health.jsx';
import Header from './Header.jsx';
import { DrumBorder } from './DongSon.jsx';

function Footer() {
  const {config}=React.useContext(Shop);
  const email=config.email||'AnNam@booknest.vn';
  return <footer className="site-footer"><DrumBorder/><div className="wrap">
    <div className="footer-grid">
      <div className="footer-story"><a href="/" className="wordmark">{config.name||'An Nam Sách'}</a>
        <p>Một nơi để tìm sách hay, những câu chuyện đẹp và cảm hứng cho mỗi ngày.</p><p>Đọc sách. Nuôi dưỡng tâm hồn.</p>
        {config.social?<a href={config.social}>Mạng xã hội</a>:<small>Instagram　·　Facebook　·　Threads</small>}</div>
      <div><h3>Về An Nam Sách</h3><a href="/gioi-thieu">Câu chuyện của chúng tôi</a><a href="/tin-sach">Tin sách & cảm hứng</a><a href={'mailto:'+email}>Liên hệ</a></div>
      <div><h3>Hỗ trợ bạn đọc</h3><a href="/gio-hang">Giỏ hàng và thanh toán</a><a href="/don">Đơn hàng của tôi</a><a href="/ket-noi">Trạng thái kết nối</a></div>
      <div><h3>Kết nối</h3><a href={'mailto:'+email}>{email}</a><span>{config.hotline}</span><span>{config.address}</span>
        {config.delivery&&<details><summary>Giao hàng</summary>{config.delivery}</details>}
        {config.returns&&<details><summary>Đổi trả</summary>{config.returns}</details>}<span>Thứ 2 – Thứ 7 · 9:00 – 18:00</span><span>Luôn sẵn lòng lắng nghe bạn.</span></div>
    </div>
    <div className="copyright"><span>© 2026 An Nam Sách. Nơi những trang sách tìm thấy bạn.</span><span>Được tạo nên từ tình yêu sách.</span></div>
  </div></footer>;
}

export default function App() {
  const [path, setPath] = useState(currentPath);
  const [revision, change] = useState(0), session = useLoad('/session'), action = useAction();
  const user = session.data?.user;
  const lastOwner = React.useRef();
  useEffect(() => {
    if (!session.data || !window.BroadcastChannel) return;
    // A login or logout in another tab changes the cookies used by this tab too.
    const channel = new BroadcastChannel('an-nam-session');
    channel.onmessage = () => {
      lastOwner.current = undefined;
      session.retry();
    };
    const owner = user?.id ?? null;
    if (lastOwner.current !== undefined && lastOwner.current !== owner) channel.postMessage('changed');
    lastOwner.current = owner;
    return () => channel.close();
  }, [session.data]);
  const shop=useLoad('/shop');
  const saved=useLoad(user?'/favorite-ids':null,user?.id);
  const [marks,setMarks]=useState(new Set());
  useEffect(()=>setMarks(new Set(saved.data)),[saved.data]);
  const mark=(id,active)=>setMarks(prev=>{
    const next=new Set(prev);
    if(active)next.add(id);else next.delete(id);
    return next;
  });
  const trackedPage=React.useRef();
  React.useLayoutEffect(()=>{
    if(!session.data)return;
    configure(session.data);
    const {pathname,searchParams:params}=new URL(path,location.origin);
    const key=JSON.stringify([path,session.data.user?.id,session.data.analytics]);
    if(trackedPage.current===key)return;
    trackedPage.current=key;
    if (/^\/(admin|quan-tri)(\/|$)/.test(pathname) ||
        (pathname==='/dang-nhap' && /^\/(admin|quan-tri)(\/|$)/.test(params.get('next')||'')))return;
    track('visit');
    const categoryId=params.get('category');
    if(categoryId)track('view_category',{categoryId});
    if(['sort','min','max','discount','author','publisher'].some(k=>params.get(k)))track('filter_product',{categoryId,sort:params.get('sort'),price:!!(params.get('min')||params.get('max'))});
  },[path,session.data]);
  const changed = () => change(n => n + 1);
  useEffect(() => {
    const expire = () => session.retry();
    window.addEventListener('admin-expired', expire);
    const sync = () => setPath(currentPath());
    window.addEventListener('popstate', sync);
    window.addEventListener('hashchange', sync);
    document.addEventListener('click', followLink);
    return () => {
      window.removeEventListener('admin-expired', expire);
      window.removeEventListener('popstate', sync);
      window.removeEventListener('hashchange', sync);
      document.removeEventListener('click', followLink);
    };
  }, []);
  const [pathname, query] = path.split('?');
  const [page, id] = pathname.split('/').slice(1);
  const params = new URLSearchParams(query);
  useEffect(() => {
    const target = document.getElementById(params.get('muc') || '');
    if (target) target.scrollIntoView(); else window.scrollTo(0, 0);
  }, [path]);
  const needLogin = ['giao-dich','gio','gio-hang','thanh-toan','tai-khoan','don','quan-tri','admin'].includes(page);
  useEffect(() => {
    if (needLogin && session.data && !user) {
      history.replaceState(null, '', '/dang-nhap?next='+encodeURIComponent(path));
      setPath(currentPath());
    }
  }, [path, needLogin, session.data, user]);
  let content;
  if (!session.data && !session.error) return <p role="status">Đang tải…</p>;
  if (page === 'ket-noi') content = <Health/>;
  else if (needLogin && session.data === undefined) content = <Result state={session}/>;
  else if (['dang-nhap','dang-ky','quen-mat-khau'].includes(page) || (!user && needLogin)) content =
    <Login key={page} mode={page === 'dang-ky' ? 'register' : page === 'quen-mat-khau' ? 'reset' : 'login'} completed={params.get('hoan-tat')} next={params.get('next') || (needLogin ? path : '/')} onUser={()=>{session.retry(); changed();}}/>;
  else if (page === 'gioi-thieu') content = <About/>;
  else if (page === 'tin-sach') content = <Result state={shop}>{()=><Journal slug={id}/>}</Result>;
  else if (page === 'sach-noi-bat' && id) content = <FeaturedDetail slug={id} user={user} onChange={changed}/>;
  else if (page === 'sach-ban-chay') content = <Bestsellers params={params}/>;
  else if (page === 'lich-su-xem') content = <ViewHistory key={user?.id} page={Math.max(1, parseInt(params.get('page'), 10) || 1)} onPrivacyChange={session.retry}/>;
  else if (page === 'danh-muc-sach' && params.get('goi-y')==='1') content = <Recommendations revision={revision}/>;
  else if (page === 'danh-muc-sach' || page === 'sach-moi') content = <BookListing recent={page==='sach-moi'} params={params}/>;
  else if (page === 'sach' && id) content = <Detail key={id} id={id} user={user} onChange={changed}/>;
  else if(page==='giao-dich'&&id) content=<PaymentPage id={id}/>;
  else if (page === 'gio-hang') content = <Cart user={user} changed={changed}/>;
  else if (page === 'gio' || page === 'thanh-toan') content = <Checkout user={user} changed={changed}/>;
  else if (page === 'tai-khoan') content = <Account signedOut={() => { session.setData({user:null}); go('/dang-nhap?hoan-tat=reset'); }} user={user} tab={params.get('muc')} onProfile={u=>session.setData({...session.data,user:u})}/>;
  else if (page === 'don' && !(id && params.get('quan-tri')==='1')) content = id ? <Order id={id}/> : <Orders/>;
  else if (page==='admin' || page==='quan-tri' || page==='don') return <React.Suspense fallback={<p>Đang tải…</p>}>
    <Admin path={page==='don'?'/admin/orders/'+id:path} user={user} logout={async()=>{await api('/logout','POST');session.setData({user:null});go('/dang-nhap');}}/>
  </React.Suspense>;
  else if (!page) content = <Catalog/>;
  else content = <p>Không tìm thấy trang. <a href="/">Về trang chủ</a></p>;
  return <Shop.Provider value={shop.data||{config:{},posts:[],banners:[]}}>
    <Header config={shop.data?.config} path={path} user={user} revision={revision} logout={()=>action.run(async()=>{
      await api('/logout','POST'); sessionStorage.removeItem('delivery-'+user.id); session.retry();changed();go('/');
    })}/>
    {user && user.role!=='customer' && <nav className="admin-nav wrap"><a href="/admin">Quản trị</a></nav>}
    <main className={!page || page==='sach-noi-bat' || (page==='sach'&&id) ? 'full-page' : 'page wrap'}>
      {action.message && <p role="alert">{action.message}</p>}
      <BookActions.Provider value={{user,changed,marks,mark,saved}}>{content}</BookActions.Provider>
    </main><Footer/>
    {(!user||user.role==='customer')&&<label className="wrap check-line">
      <input type="checkbox" disabled={action.busy||!!navigator.globalPrivacyControl} checked={session.data?.analytics!==false&&!navigator.globalPrivacyControl}
        onChange={e=>{const enabled=e.target.checked;action.run(async()=>{
          await api('/privacy','PUT',{enabled});session.retry();
          return enabled?'Đã bật phân tích.':'Đã dừng ghi nhận hành vi.';
        })}}/> Cho phép phân tích hành vi và cá nhân hóa gợi ý
    </label>}
  </Shop.Provider>;
}
