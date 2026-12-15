import React, { useEffect, useRef, useState } from 'react';
import { useLoad } from './ui.jsx';
import { LacBird } from './DongSon.jsx';
import HeaderSearch from './HeaderSearch.jsx';
import { favoritesUrl, Heart } from './Favorites.jsx';

const navigation = [
  ['Trang chủ', '/'], ['Sách mới', '/sach-moi'], ['Sách bán chạy', '/sach-ban-chay'],
  ['Danh mục sách', '/danh-muc-sach'], ['Tin sách', '/tin-sach'], ['Giới thiệu', '/gioi-thieu']
];

function CartCount({ revision }) {
  const cart = useLoad('/cart', revision);
  const count = cart.data?.items.reduce((sum, item) => sum + item.quantity, 0);
  return count == null ? null : <span className="cart-count">{count}</span>;
}

export default function Header({ config,user, path, revision, logout }) {
  const activePath = '/' + (path.split('?')[0].split('/')[1] || '');
  const query = new URLSearchParams(path.split('?')[1]).get('q') || '';
  const [panel, setPanel] = useState(null);
  const account = useRef(null), menu = useRef(null), search = useRef(null);
  useEffect(() => { setPanel(null); }, [path]);
  useEffect(() => {
    if (!panel) return;
    const dismissOutside = e => {
      if (e.target.closest?.('[data-panel]')?.dataset.panel !== panel) setPanel(p => p === panel ? null : p);
    };
    const escape = e => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      ({ account, menu, search })[panel].current?.focus();
      setPanel(null);
    };
    document.addEventListener('pointerdown', dismissOutside);
    document.addEventListener('focusin', dismissOutside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', dismissOutside);
      document.removeEventListener('focusin', dismissOutside);
      document.removeEventListener('keydown', escape);
    };
  }, [panel]);
  const links = navigation.map(([label,href]) => <a key={href} href={href}
    aria-current={activePath === href ? 'page' : undefined}>{label}</a>);
  const close = () => setPanel(null);
  return <header className="site-header" onClick={e => { if (e.target.closest('a')) close(); }}>
    <div className="announcement"><div className="announcement-inner wrap">
      <LacBird/><span>Gói ghém từng trang sách, gửi trao những điều hay.</span><LacBird/>
    </div></div>
    <div className="masthead wrap">
      <a className="brand" href="/">{config?.logo&&<img height="32" src={config.logo} alt=""/>}{config?.name||'An Nam Sách'}<small>ĐỌC SÁCH · NUÔI DƯỠNG TÂM HỒN</small></a>
      <HeaderSearch query={query} open={panel==='search'} trigger={search} show={() => setPanel('search')} close={close}/>
      <div className="header-tools">
        <div className="header-control" data-panel="account"
          onPointerEnter={e => { if (e.pointerType==='mouse') setPanel('account'); }}
          onPointerLeave={e => { if (e.pointerType==='mouse' && !e.currentTarget.contains(document.activeElement)) setPanel(p => p === 'account' ? null : p); }}>
          <button className="account-trigger" ref={account} aria-expanded={panel==='account'} aria-controls={panel==='account' ? 'account-panel' : undefined}
            onClick={e => setPanel(p => e.nativeEvent.pointerType === 'mouse' ? 'account' : p === 'account' ? null : 'account')}>
            <i className="icon person" aria-hidden="true"/><span>{user?.name || 'Tài khoản'}</span></button>
          {panel==='account' && <nav className="header-popup account-popup" id="account-panel" aria-label="Tùy chọn tài khoản">
            {user ? <>
              <a href="/tai-khoan"><strong>{user.name}</strong></a><a href="/tai-khoan?muc=dia-chi">Sổ địa chỉ</a>
              <a href={favoritesUrl}><Heart/>Yêu thích</a>
              <a href="/tai-khoan?muc=don-mua">Đơn hàng của tôi</a>
              <button className="text-button" onClick={() => {close(); logout();}}>Đăng xuất</button>
            </> : <><a className="button" href="/dang-nhap">Đăng nhập</a><a className="button secondary" href="/dang-ky">Đăng ký</a></>}
          </nav>}
        </div>
        <a href={favoritesUrl} aria-label="Sách yêu thích"><Heart/></a>
        <a href="/gio-hang" aria-label="Giỏ hàng" className="bag-link"><i className="icon bag"/><span>Giỏ hàng</span>{user && <CartCount key={user.id} revision={revision}/>}</a>
        <div className="header-control" data-panel="menu">
          <button ref={menu} className="menu-toggle" aria-label="Menu điều hướng" aria-expanded={panel==='menu'} onClick={() => setPanel(p => p==='menu' ? null : 'menu')}>☰</button>
          {panel==='menu' && <nav className="header-popup menu-popup" aria-label="Menu điều hướng">{links}<a href="/danh-muc-sach?goi-y=1">Dành riêng cho bạn</a></nav>}
        </div>
      </div>
    </div>
    <nav className="main-nav wrap" aria-label="Điều hướng chính">{links}</nav>
  </header>;
}
