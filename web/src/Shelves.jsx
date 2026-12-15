import React from 'react';
import { recordSearchClick, Book, go, Result, useLoad } from './ui.jsx';

export function newReleases(books) {
  const today = new Date(Date.now()+7*3600000).toISOString().slice(0,10);
  return books.filter(b=>b.isNew || (b.releasedAt && b.releasedAt.slice(0,10)<=today))
    .map(b=>({...b,releasedAt:b.releasedAt||b.createdAt||today}))
    .sort((a,b)=>Number(b.isNew)-Number(a.isNew) || b.releasedAt.localeCompare(a.releasedAt) || a.name.localeCompare(b.name,'vi'));
}
const formatDay = date => date.slice(0,10).split('-').reverse().join('/');
function CategorySelect({ categories, value, onChange }) {
  return <label>Thể loại<select name="category" defaultValue={value} onChange={onChange}>
    <option value="">Tất cả thể loại</option>{categories.map(c=><option value={c.id} key={c.id}>{c.name}</option>)}
  </select></label>;
}
function matches(book, params, category) {
  const max=params.get('max'), min=params.get('min');
  return (!category || book.categoryId===category)
    && (!min || book.price>=Number(min)) && (!max || book.price<=Number(max));
}
function CatalogFilters({ categories, params, category }) {
  const min=params.get('min') || '', max=params.get('max') || '';
  return <form className="catalog-filters" onSubmit={e=>{
    e.preventDefault();
    const upper=e.currentTarget.elements.namedItem('max');
    const lower=e.currentTarget.elements.namedItem('min');
    if (lower.value && upper.value && Number(lower.value)>Number(upper.value)) {
      upper.setCustomValidity('Giá đến phải lớn hơn hoặc bằng giá từ.');
      upper.reportValidity();
      upper.setCustomValidity('');
      return;
    }
    const values=new URLSearchParams();
    for(const [key,value] of new FormData(e.currentTarget)) if(value.trim()) values.set(key,value.trim());
    go('/danh-muc-sach'+(values.size?'?'+values:''));
  }}>
    <label>Tìm sách<input type="search" name="q" placeholder="Tên sách hoặc tác giả" defaultValue={params.get('q') || ''}/></label>
    <CategorySelect categories={categories} value={category}/>
    <label>Giá từ (₫)<input type="number" min="0" name="min" placeholder="0" defaultValue={min}/></label>
    <label>Giá đến (₫)<input type="number" min="0" name="max" placeholder="Không giới hạn" defaultValue={max}/></label>
    <label>Sắp xếp<select name="sort" defaultValue={params.get('sort') || ''}>
      <option value="">Mặc định</option><option value="asc">Giá tăng dần</option><option value="desc">Giá giảm dần</option>
      <option value="new">Phát hành mới nhất</option></select></label>
    <button>Áp dụng</button><a href="/danh-muc-sach" onClick={e=>e.currentTarget.closest('form').reset()}>Xóa bộ lọc</a>
  </form>;
}
export function BookListing({ recent, params }) {
  const term = params.get('q') || '';
  const books=useLoad(term ? '/products?' + new URLSearchParams({q: term}) : '/products'), cats=useLoad('/categories');
  const base=recent?'/sach-moi':'/danh-muc-sach';
  const topic=params.get('the-loai');
  const topicCategory=cats.data?.find(c=>c.name===topic || (topic==='Lịch sử - Văn hóa' && c.name==='Lịch sử'));
  const category=params.get('category') || topicCategory?.id || '';
  const filtered=books.data?.filter(b=>(!topic || category) && matches(b,params,category)) || [];
  const sort=params.get('sort');
  const rows=recent ? newReleases(filtered) : filtered;
  if (!recent && ['asc','desc'].includes(sort)) rows.sort((a,b)=>(a.price-b.price)*(sort==='asc'?1:-1));
  if (!recent && sort==='new') rows.sort((a,b)=>(b.releasedAt || '').localeCompare(a.releasedAt || ''));
  return <><h1>{recent?'Sách mới':'Danh mục sách'}</h1>
    <Result state={cats} empty={null}>{categories=>recent ?
      <div className="release-filter"><CategorySelect key={category} categories={categories} value={category}
        onChange={e=>go(base+(e.target.value?'?'+new URLSearchParams({category:e.target.value}):''))}/></div>
      : <CatalogFilters key={params.toString()} categories={categories} params={params} category={category}/>}</Result>
    <Result state={books} empty={null}>{()=><>
      <p className="result-count" role="status">{rows.length} kết quả</p>
      {rows.length ? <div className="shelf">{rows.map(b=><div key={b.id}><Book book={b} onClick={term ? () => recordSearchClick(b.id) : undefined}/>
        {recent && <small className="release-date">Phát hành <time dateTime={b.releasedAt.slice(0,10)}>{formatDay(b.releasedAt)}</time></small>}</div>)}</div>
        : <p className="notice">Không tìm thấy sách phù hợp. <a href={base}>Xóa bộ lọc</a></p>}
    </>}</Result></>;
}

export function Bestsellers({ params }) {
  const period=params.get('ky')==='tat-ca'?'all':'month';
  const sales=useLoad('/bestsellers?period='+period);
  return <><h1>Sách bán chạy</h1>
    <nav className="tabs" aria-label="Kỳ xếp hạng">{[['month','Tháng này'],['all','Tất cả']].map(([key,label])=>
      <a key={key} aria-current={key===period?'page':undefined} href={'/sach-ban-chay'+(key==='all'?'?ky=tat-ca':'')}>{label}</a>)}</nav>
    <Result state={sales} empty="Chưa có sách bán ra trong kỳ này.">{rows=>
      <ol className="sales-list">{rows.map((b,i)=><li key={b.id} className={i<3?'top-seller':undefined}>
        <Book book={b} rank={i+1}/><span className="sold">Đã bán {b.sold.toLocaleString('vi-VN')} cuốn</span>
      </li>)}</ol>}</Result></>;
}
