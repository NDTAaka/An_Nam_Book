import React, { useState } from 'react';
import { api, date, Field, money, Result, useAction, useLoad } from './ui.jsx';
import { useStories, articleUrl } from './Reading.jsx';
import { Orders } from './Orders.jsx';

const sections = [
  ['','Tổng quan'],['sach','Quản lý sách'],['don','Đơn hàng'],['khach-hang','Khách hàng'],
  ['danh-gia','Đánh giá'],['bai-viet','Bài viết'],['bao-cao','Phân tích hành vi và hiệu quả gợi ý'],
];
export function AdminNav({ path }) {
  return <nav className="admin-nav wrap" aria-label="Quản trị">{sections.map(([id,label]) => {
    const href = '/quan-tri' + (id ? '/' + id : '');
    return <a key={href} href={href} aria-current={path===href ? 'page' : undefined}>{label}</a>;
  })}</nav>;
}
function Overview() {
  const state = useLoad('/admin/overview');
  return <><h1>Tổng quan</h1><Result state={state}>{r => <div className="stats">
    <a href="/quan-tri/don"><strong>{r.pending}</strong> đơn chờ xác nhận</a>
    <a href="/quan-tri/sach"><strong>{r.products}</strong> đầu sách</a>
    <a href="/quan-tri/khach-hang"><strong>{r.customers}</strong> khách hàng</a>
  </div>}</Result></>;
}
function Customers() {
  const state = useLoad('/admin/customers');
  return <><h1>Khách hàng</h1><Result state={state}>{rows => <ul className="list">{rows.map(row =>
    <li key={row.id}>{row.name} · {row.email}<small>{row._count.orders} đơn hàng</small></li>)}</ul>}</Result></>;
}
export function Administration({ section }) {
  const stories = useStories();
  switch(section) {
    case undefined: return <Overview/>;
    case 'sach': return <Books/>;
    case 'don': return <Orders admin/>;
    case 'khach-hang': return <Customers/>;
    case 'bao-cao': return <Report/>;
    case 'bai-viet': return <><h1>Bài viết</h1><ul className="list">{stories.map(story =>
      <li key={story.slug}><a href={articleUrl(story)}>{story.title}</a><small>{story.tag} · {story.date}</small></li>)}</ul></>;
    case 'danh-gia': return <><h1>Đánh giá</h1><p>Cửa hàng chưa thu thập đánh giá từ khách. Các đánh giá trên trang Nhà Giả Kim là nội dung minh họa.</p></>;
    default: return <p>Không tìm thấy mục quản trị.</p>;
  }
}

function Edit({ book, categories, saved }) {
  const action = useAction();
  return <section className="panel">
      <h2>{book?'Chỉnh sửa sách':'Thêm sách'}</h2>
      <form onSubmit={e=>{
    e.preventDefault();const input=Object.fromEntries(new FormData(e.currentTarget));
    const data={...input,stock:Number(input.stock),price:Number(input.price),visible:input.visible==='on'};
    action.run(async()=>{await api('/admin/products'+(book?'/'+book.id:''),book?'PUT':'POST',data);saved();return 'Đã lưu sách.';});
  }}>
        <Field
          label="Mã sách"
          name="id"
          readOnly={!!book}
          defaultValue={book?.id}
          pattern="[a-zA-Z0-9_\-]+"
          required/>
        <Field label="Tên sách" name="name" defaultValue={book?.name} required/>
        <Field label="Tác giả" name="author" defaultValue={book?.author} required/>
        <Field label="Ngày phát hành" name="releasedAt" type="date" defaultValue={book?.releasedAt?.slice(0,10) || ''}/>
        <label>Thể loại<select name="categoryId" defaultValue={book?.categoryId}>
            {categories.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}
          </select></label>
        <label>Mô tả<textarea name="description" defaultValue={book?.description} required/></label>
        <Field label="Giá (đồng)" name="price" type="number" min="0" defaultValue={book?.price} required/>
        <Field label="Tồn kho" name="stock" type="number" min="0" defaultValue={book?.stock??0} required/>
        <label className="row"><input name="visible" type="checkbox" defaultChecked={book?.visible??true}/>Hiển thị sách</label>
        <button disabled={action.busy}>Lưu sách</button>
      </form>
      <p role="status">{action.message}</p>
    </section>;
}
export function Books() {
  const books = useLoad('/admin/products'),
    cats = useLoad('/categories'),
    [selected, set] = useState(null);
  return <>
      <h1>Quản lý sách</h1>
      <Result state={cats}>
        {categories=><div className="columns">
          <div>
            <button onClick={()=>set(null)}>Thêm sách mới</button>
            <Result state={books}>
              {rows=><ul className="list">
                {rows.map(b=><li key={b.id}>
                  <button className="text-button" onClick={()=>set(b)}>{b.id} · {b.name}</button>
                  <small>{money(b.price)} · Tồn {b.stock} · {b.visible?'Hiển thị':'Đã ẩn'}</small>
                </li>)}
              </ul>}
            </Result>
          </div>
          <Edit key={selected?.id||'new'} book={selected} categories={categories} saved={books.retry}/>
        </div>}
      </Result>
    </>;
}

function localDay(ms) { return new Date(ms + 7 * 3600000).toISOString().slice(0, 10); }
export function Report() {
  const [range, set] = useState({ from: localDay(Date.now() - 29 * 86400000), to: localDay(Date.now()) });
  const report = useLoad('/admin/report?' + new URLSearchParams(range));
  const percent = x => (x * 100).toLocaleString('vi-VN', { maximumFractionDigits: 2 }) + '%';
  return <>
      <h1>Hành vi khách hàng</h1>
      <form className="row" onSubmit={e=>{e.preventDefault();set(Object.fromEntries(new FormData(e.currentTarget)));}}>
        <Field label="Từ ngày (giờ Việt Nam)" name="from" type="date" defaultValue={range.from} required/>
        <Field label="Đến hết ngày" name="to" type="date" defaultValue={range.to} required/>
        <button>Xem báo cáo</button>
      </form>
      <Result state={report}>
        {r=><>
          <section className="panel">
            <h2>Phễu mua hàng</h2>
            <div className="stats">
              {[['Phiên xem',r.viewed],['Thêm giỏ sau khi xem',r.added],['Mua sau khi thêm',r.bought],['Chuyển đổi',percent(r.conversion)]].map(([k,v])=><div key={k}>
                <strong>{v}</strong>
                {k}
              </div>)}
            </div>
          </section>
          <section className="panel">
            <h2>Nhấp gợi ý · {percent(r.ctr)}</h2>
            <p>Lượt nhấp sách được đề xuất trong kỳ · {r.recommendationClicks}</p>
            <p>{r.clicked} trong {r.impressions} lượt hiển thị có ít nhất một lần nhấp.</p>
            <p>Lượt chọn sách từ tìm kiếm · {r.searchClicks}</p>
          </section>
          <section>
            <h2>Sách được xem nhiều</h2>
            {r.top.length?<ol>{r.top.map(e=><li key={e.productId}>{e.name} · {e.count} lượt xem</li>)}</ol>:<p>Chưa có lượt xem trong khoảng này.</p>}
          </section>
          <section>
            <h2>Sự kiện gần nhất</h2>
            {r.recent.length?<ul className="list">
              {r.recent.map(e=><li key={e.id}><strong>{e.type}</strong> · {date(e.at)} · {e.orderId||e.productId}<small>Phiên {e.sessionId} · Sự kiện {e.id}{e.impressionId&&(" · Thẻ "+e.impressionId)}</small></li>)}
            </ul>:<p>Chưa có sự kiện.</p>}
          </section>
        </>}
      </Result>
    </>;
}
