import React, { useEffect, useState } from 'react';
import {
  LayoutDashboard,
  LibraryBig,
  Layers,
  PenLine,
  Building,
  Boxes,
  ShoppingBag,
  Users,
  TicketPercent,
  Star,
  Images,
  Newspaper,
  ChartColumn,
  Activity,
  BrainCircuit,
  ShieldCheck,
  Settings,
  LogOut,
  PanelLeft,
  Search,
  Bell,
  ExternalLink,
  BookOpen,
  TriangleAlert,
  ChevronDown,
} from 'lucide-react';
import { go, useLoad } from '../ui.jsx';
import {CreditCard,ChartScatter,FlaskConical} from 'lucide-react';
import Payments from './Payments.jsx';
import Behavior from './Behavior.jsx';
import { OrderDetail } from './Order.jsx';
import { Lists } from './Lists.jsx';
import { Insights, SettingsPage } from './Insights.jsx';
import './admin.css';

const Lab = React.lazy(()=>import('./Lab.jsx'));
const Dashboard = React.lazy(() =>
  import('./Dashboard.jsx').then((module) => ({ default: module.Dashboard })),
);

const groups = [
  [
    'Điều hành',
    ['dashboard', 'Tổng quan', LayoutDashboard],
    ['orders', 'Đơn hàng', ShoppingBag],
    ['payments','Giao dịch',CreditCard],
    ['inventory', 'Quản lý kho', Boxes],
    ['customers', 'Khách hàng', Users],
  ],
  [
    'Tủ sách',
    ['books', 'Quản lý sách', LibraryBig],
    ['categories', 'Danh mục', Layers],
    ['authors', 'Tác giả', PenLine],
    ['publishers', 'Nhà xuất bản', Building],
  ],
  [
    'Kinh doanh',
    ['coupons', 'Mã giảm giá', TicketPercent],
    ['reviews', 'Đánh giá', Star],
    ['banners', 'Banner', Images],
    ['posts', 'Tin tức', Newspaper],
  ],
  [
    'Dữ liệu',
    ['reports', 'Thống kê doanh thu', ChartColumn],
    ['analytics', 'Phân tích hành vi', Activity],
    ['customer-segments','Phân nhóm khách hàng',ChartScatter],
    ['ai-evaluation','Đánh giá AI và A/B',FlaskConical],
    ['recommendations', 'Hệ thống gợi ý AI', BrainCircuit],
  ],
  ['Hệ thống', ['users', 'Tài khoản quản trị', ShieldCheck], ['settings', 'Cài đặt', Settings]],
];
const legacy = {
  sach: 'books',
  don: 'orders',
  'khach-hang': 'customers',
  'bao-cao': 'analytics',
  'danh-gia': 'reviews',
  'bai-viet': 'posts',
};
export default function Layout({ user, path, logout }) {
  const [compact, setCompact] = useState(false),
    [mobile, setMobile] = useState(false),
    [menu, setMenu] = useState(false);
  const [pathname, query] = path.split('?'),
    [, prefix, slug, id] = pathname.split('/');
  const page =
    (prefix === 'quan-tri' ? legacy[slug] : slug) || (user.role === 'staff' ? 'orders' : 'dashboard');
  const allowed = (key) =>
    user.role === 'super_admin' ||
    (user.role === 'admin' && !['users', 'settings'].includes(key)) ||
    (user.role === 'staff' && ['inventory', 'orders'].includes(key));
  const item = groups.flatMap((g) => g.slice(1)).find(([key]) => key === page);
  useEffect(() => {
    setMobile(false);
    setMenu(false);
  }, [path]);
  if (!item || !allowed(page))
    return (
      <main className="page wrap">
        <h1>403 · Bạn không có quyền truy cập</h1>
        <a href="/">Về nhà sách</a>
      </main>
    );
  const toggle = () => (matchMedia('(max-width: 960px)').matches ? setMobile(!mobile) : setCompact(!compact));
  return (
    <div
      className={'ans ' + (compact ? 'compact ' : '') + (mobile ? 'opened' : '')}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          setMobile(false);
          setMenu(false);
        }
      }}
    >
      {mobile && <button className="veil" aria-label="Đóng menu" onClick={toggle} />}
      <aside className="rail">
        <a className="ans-logo" href="/admin">
          <BookOpen />
          <span>An Nam Sách</span>
        </a>
        <nav>
          {groups.map(([title, ...links]) => {
            const views = links.filter(([key]) => allowed(key));
            return (
              views.length > 0 && (
                <details
                  key={title + page + compact}
                  open={compact || views.some(([key]) => key === page) || title !== 'Hệ thống'}
                >
                  <summary>
                    {title}
                    <ChevronDown size={14} />
                  </summary>
                  {views.map(([key, label, Icon]) => (
                    <a
                      key={key}
                      href={'/admin/' + key}
                      title={label}
                      aria-label={label}
                      aria-current={page === key ? 'page' : undefined}
                    >
                      <Icon size={18} />
                      <span>{label}</span>
                    </a>
                  ))}
                </details>
              )
            );
          })}
        </nav>
        <button onClick={logout} title="Đăng xuất">
          <LogOut size={18} />
          <span>Đăng xuất</span>
        </button>
      </aside>
      <div className="workspace">
        <header className="bar">
          <button onClick={toggle} aria-label="Thu gọn hoặc mở menu">
            <PanelLeft />
          </button>
          <span className="crumb">
            Quản trị　/　<b>{item[1]}</b>
          </span>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              go('/admin/orders?q=' + encodeURIComponent(e.target.elements.q.value));
            }}
          >
            <Search size={17} />
            <input name="q" aria-label="Tìm nhanh đơn hàng" placeholder="Tìm đơn, số điện thoại…" />
          </form>
          <a href="/" target="_blank" title="Xem website" aria-label="Xem website">
            <ExternalLink />
          </a>
          <Alerts key={path} />
          <button className="profile" onClick={() => setMenu(!menu)} aria-expanded={menu}>
            <b className="avatar">{user.name[0]}</b>
            <span>{user.name}</span>
            <ChevronDown size={16} />
          </button>
          {menu && (
            <div className="account-menu card">
              <strong>{user.name}</strong>
              <small>{user.email}</small>
              <a href="/tai-khoan">Thông tin cá nhân</a>
              <button onClick={logout}>Đăng xuất</button>
            </div>
          )}
        </header>
        <main key={path}>
          <h1>{item[1]}</h1>
          {page==='payments'?<Payments/>:['dashboard', 'reports','customer-segments','ai-evaluation'].includes(page) ? (
            <React.Suspense
              fallback={
                <div className="loading" role="status">
                  Đang tải biểu đồ…
                </div>
              }
            >
              {['ai-evaluation','customer-segments'].includes(page)?<Lab page={page}/>:<Dashboard page={page} />}
            </React.Suspense>
          ) : page==='analytics' ? <Behavior/> : page==='recommendations' ? (
            <Insights page={page} />
          ) : page === 'settings' ? (
            <SettingsPage />
          ) : page === 'orders' && id ? (
            <OrderDetail id={id} />
          ) : (
            <Lists {...{ page, query, user }} />
          )}
        </main>
      </div>
    </div>
  );
}
function Alerts() {
  const state = useLoad('/admin/alerts');
  useEffect(() => {
    const timer = setInterval(state.retry, 60000);
    return () => clearInterval(timer);
  }, []);
  return (
    state.data?.enabled && (
      <>
        <a title="Đơn chờ xác nhận" href="/admin/orders?status=pending">
          <Bell />
          <sup>{state.data.pending}</sup>
        </a>
        <a title="Sách sắp hết" href="/admin/inventory?stock=low">
          <TriangleAlert />
          <sup>{state.data.low}</sup>
        </a>
      </>
    )
  );
}
