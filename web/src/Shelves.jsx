import React from 'react';
import { track } from './tracking.js';
import { recordSearchClick, Book, go, Result, useLoad } from './ui.jsx';

const formatDay = date => date.slice(0,10).split('-').reverse().join('/');
function CategorySelect({ categories, value, onChange }) {
  return <label>Thể loại<select name="category" defaultValue={value} onChange={onChange}>
    <option value="">Tất cả thể loại</option>{categories.map(c=><option value={c.id} key={c.id}>{c.name} ({c.count})</option>)}
  </select></label>;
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
      <option value="new">Mới nhất</option><option value="discount">Giảm nhiều nhất</option></select></label>
    <label>Tác giả<input name="author" defaultValue={params.get('author')||''}/></label>
    <label>Nhà xuất bản<input name="publisher" defaultValue={params.get('publisher')||''}/></label>
    <label className="check-line"><input type="checkbox" name="discount" value="1" defaultChecked={params.get('discount')==='1'}/>Đang giảm giá</label>
    <button>Áp dụng</button><a href="/danh-muc-sach" onClick={e=>e.currentTarget.closest('form').reset()}>Xóa bộ lọc</a>
  </form>;
}
export function BookListing({ recent, params }) {
  const term = params.get('q') || '';
  React.useEffect(() => {
    if (term.trim()) track('search',{keyword:term});
  }, [term]);
  const cats=useLoad('/categories');
  const base=recent?'/sach-moi':'/danh-muc-sach';
  const topic=params.get('the-loai');
  const topicCategory=cats.data?.find(c=>c.name===topic || (topic==='Lịch sử - Văn hóa' && c.name==='Lịch sử'));
  const category=params.get('category') || topicCategory?.id || '';
  const request=new URLSearchParams(params);
  request.set('category',category || (topic?'__none__':''));
  request.set('recent',recent?'1':'0');
  request.set('paged','1');
  request.set('size','20');
  const books=useLoad('/products?'+request);
  const {rows:items=[],page=1,total=0,size=20}=books.data||{};
  const rows=items;
  const pageLink=n=>{
    const next=new URLSearchParams(params);
    next.set('page',n);
    return base+'?'+next;
  };
  return <><h1>{recent?'Sách mới':'Danh mục sách'}</h1>
    <Result state={cats} empty={null}>{categories=>recent ?
      <div className="release-filter"><CategorySelect key={category} categories={categories} value={category}
        onChange={e=>go(base+(e.target.value?'?'+new URLSearchParams({category:e.target.value}):''))}/></div>
      : <CatalogFilters key={params.toString()} categories={categories} params={params} category={category}/>}</Result>
    <Result state={books} empty={null}>{()=><>
      <p className="result-count" role="status">{total} kết quả</p>
      {rows.length ? <div className="shelf">{rows.map(b=><div key={b.id}><Book book={b} onClick={term ? () => recordSearchClick(b.id) : undefined}/>
        {recent && b.releasedAt && <small className="release-date">Phát hành <time dateTime={b.releasedAt.slice(0,10)}>{formatDay(b.releasedAt)}</time></small>}</div>)}</div>
        : <p className="notice">Không tìm thấy sách phù hợp. <a href={base}>Xóa bộ lọc</a></p>}
      {total>size&&<nav className="shelf-pages" aria-label="Trang sách">
        {page>1&&<a href={pageLink(page-1)}>← Trang trước</a>}
        <span>Trang {page} / {Math.ceil(total/size)}</span>
        {page*size<total&&<a href={pageLink(page+1)}>Trang sau →</a>}
      </nav>}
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
