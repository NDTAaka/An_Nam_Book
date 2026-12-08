import React, { useEffect, useState } from 'react';
import { api, go, Result, useAction, useLoad } from './ui.jsx';
import { Catalog, Detail, FeaturedDetail, Recommendations } from './Store.jsx';
import { About, Journal } from './Reading.jsx';
import { Bestsellers, BookListing } from './Shelves.jsx';
import { currentPath, followLink } from './router.js';
import { Order, Orders } from './Orders.jsx';
import Cart from './Cart.jsx';
import Account from './Account.jsx';
import Checkout from './Checkout.jsx';
import { Administration, AdminNav } from './Admin.jsx';
import Login from './Login.jsx';
import Health from './Health.jsx';
import Header from './Header.jsx';
import { DrumBorder } from './DongSon.jsx';

function Footer() {
  return <footer className="site-footer"><DrumBorder/><div className="wrap">
    <div className="footer-grid">
      <div className="footer-story"><a href="/" className="wordmark">An Nam Sách</a>
        <p>Một nơi để tìm sách hay, những câu chuyện đẹp và cảm hứng cho mỗi ngày.</p><p>Đọc sách. Nuôi dưỡng tâm hồn.</p>
        <small>Instagram　·　Facebook　·　Threads</small></div>
      <div><h3>Về An Nam Sách</h3><a href="/gioi-thieu">Câu chuyện của chúng tôi</a><a href="/tin-sach">Tin sách & cảm hứng</a><a href="mailto:AnNam@booknest.vn">Liên hệ</a></div>
      <div><h3>Hỗ trợ bạn đọc</h3><a href="/gio-hang">Giỏ hàng và thanh toán</a><a href="/don">Đơn hàng của tôi</a><a href="/ket-noi">Trạng thái kết nối</a></div>
      <div><h3>Kết nối</h3><a href="mailto:AnNam@booknest.vn">AnNam@booknest.vn</a><span>Thứ 2 – Thứ 7 · 9:00 – 18:00</span><span>Luôn sẵn lòng lắng nghe bạn.</span></div>
    </div>
    <div className="copyright"><span>© 2026 An Nam Sách. Nơi những trang sách tìm thấy bạn.</span><span>Được tạo nên từ tình yêu sách.</span></div>
  </div></footer>;
}

export default function App() {
  const [path, setPath] = useState(currentPath);
  const [revision, change] = useState(0), session = useLoad('/session'), action = useAction();
  const user = session.data?.user;
  const changed = () => change(n => n + 1);
  useEffect(() => {
    const sync = () => setPath(currentPath());
    window.addEventListener('popstate', sync);
    window.addEventListener('hashchange', sync);
    document.addEventListener('click', followLink);
    return () => {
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
  const needLogin = ['gio','gio-hang','thanh-toan','tai-khoan','don','quan-tri'].includes(page);
  useEffect(() => {
    if (needLogin && session.data && !user) {
      history.replaceState(null, '', '/dang-nhap?next='+encodeURIComponent(path));
      setPath(currentPath());
    }
  }, [path, needLogin, session.data, user]);
  let content;
  if (page === 'ket-noi') content = <Health/>;
  else if (needLogin && session.data === undefined) content = <Result state={session}/>;
  else if (['dang-nhap','dang-ky','quen-mat-khau'].includes(page) || (!user && needLogin)) content =
    <Login key={page} mode={page === 'dang-ky' ? 'register' : page === 'quen-mat-khau' ? 'reset' : 'login'} completed={params.get('hoan-tat')} next={params.get('next') || (needLogin ? path : '/')} onUser={u=>{if (u) session.setData({user:u}); else session.retry(); changed();}}/>;
  else if (page === 'gioi-thieu') content = <About/>;
  else if (page === 'tin-sach') content = <Journal slug={id}/>;
  else if (page === 'sach-noi-bat' && id === 'nha-gia-kim') content = <FeaturedDetail user={user} onChange={changed}/>;
  else if (page === 'sach-ban-chay') content = <Bestsellers params={params}/>;
  else if (page === 'danh-muc-sach' && params.get('goi-y')==='1') content = <Recommendations revision={revision}/>;
  else if (page === 'danh-muc-sach' || page === 'sach-moi') content = <BookListing recent={page==='sach-moi'} params={params}/>;
  else if (page === 'sach' && id) content = <Detail key={id} id={id} user={user} onChange={changed}/>;
  else if (page === 'gio-hang') content = <Cart user={user} changed={changed}/>;
  else if (page === 'gio' || page === 'thanh-toan') content = <Checkout user={user} changed={changed}/>;
  else if (page === 'tai-khoan') content = <Account signedOut={() => { session.setData({user:null}); go('/dang-nhap?hoan-tat=reset'); }} user={user} tab={params.get('muc')} onProfile={u=>session.setData({user:u})}/>;
  else if (page === 'don') content = id ? <Order id={id} admin={user.role==='admin' && params.get('quan-tri')==='1'}/> : <Orders/>;
  else if (page === 'quan-tri') content = user.role === 'admin' ? <Administration section={id}/> : <p>Chỉ dành cho quản trị viên.</p>;
  else if (!page) content = <Catalog/>;
  else content = <p>Không tìm thấy trang. <a href="/">Về trang chủ</a></p>;
  return <>
    <Header path={path} user={user} revision={revision} logout={()=>action.run(async()=>{
      await api('/logout','POST'); sessionStorage.removeItem('delivery-'+user.id); session.retry();changed();go('/');
    })}/>
    {user?.role==='admin' && <AdminNav path={pathname}/>}
    <main className={!page || page==='sach-noi-bat' || (page==='sach'&&id) ? 'full-page' : 'page wrap'}>
      {action.message && <p role="alert">{action.message}</p>}{content}
    </main><Footer/>
  </>;
}
