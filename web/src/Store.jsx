import { track } from './tracking.js';
import { articleUrl, Shop, useStories } from './Reading.jsx';
import { newReleases } from './Shelves.jsx';
import { DrumFace } from './DongSon.jsx';
import { FavoriteButton, Heart } from './Favorites.jsx';
import React, { useEffect, useRef, useState } from 'react';
import { api, Book, categoryArt, Cover, go, money, QuickView, Result, useAction, useLoad } from './ui.jsx';

function Recommendation({book,position,version,ranked,recommendationId}){
  const ref=useRef(null), id=useRef(null);
  function observe(){
    if(id.current||document.hidden||!ref.current)return;
    const box=ref.current.getBoundingClientRect();
    const area=Math.max(0,Math.min(innerHeight,box.bottom)-Math.max(0,box.top))*Math.max(0,Math.min(innerWidth,box.right)-Math.max(0,box.left));
    if(!area||area<box.width*box.height*0.25)return;
    id.current=crypto.randomUUID();
    track('impression',{eventId:id.current,productId:book.id,recommendationId,version,position});
  }
  useEffect(()=>{
    const observer=new IntersectionObserver(observe,{threshold:[0,0.25,0.5]});
    observer.observe(ref.current);
    document.addEventListener('visibilitychange',observe);
    return ()=>{observer.disconnect();document.removeEventListener('visibilitychange',observe)};
  },[]);
  function open(){
    observe();
    if(id.current)track('click',{productId:book.id,impressionId:id.current});
  }
  return <div ref={ref}><Book book={book} onClick={open} rank={ranked && position}/></div>
}

function SectionHeading({ eyebrow, title, children }) {
  return <div className="section-heading"><div>{eyebrow && <p className="eyebrow">{eyebrow}</p>}<h2>{title}</h2></div>{children}</div>;
}

function RecommendationShelf({ rec, limit }) {
  return <Result state={rec}>{r=>r.items.length ? <div className="shelf">
    {r.items.slice(0,limit).map((book,i)=><Recommendation key={(r.recommendationId||r.version)+'-'+book.id} recommendationId={r.recommendationId} book={book} version={r.version} ranked position={i+1}/>)}
  </div> : <p>Chưa có sách phù hợp.</p>}</Result>;
}
export function Recommendations({ revision }) {
  const rec = useLoad('/recommendations/personalized', revision);
  return <><h1>Dành riêng cho bạn</h1><RecommendationShelf rec={rec}/></>;
}
export function Picks({source,title,revision}){
 const [days,set]=useState(7);
 const state=useLoad('/recommendations/'+source+(source==='trending'?'?days='+days:''),revision);
 if(!state.data?.items?.length&&source!=='trending')return null;
 return <section className="band wrap"><SectionHeading title={title}>
 {source==='trending'&&<select aria-label="Thời gian thịnh hành" value={days} onChange={e=>set(e.target.value)}>
 <option value="1">24 giờ</option><option value="7">7 ngày</option><option value="30">30 ngày</option></select>}</SectionHeading>
 <RecommendationShelf rec={state} limit={4}/></section>;
}
export function Catalog() {
  const stories=useStories().slice(0,3);
  const {banners}=React.useContext(Shop);
  const books = useLoad('/products?featured=1&size=4'), topics=useLoad('/categories'),latest=useLoad('/products?recent=1&size=4');
  const sales = useLoad('/bestsellers?period=month');
  const releases = latest.data ? { ...latest, data: newReleases(latest.data) } : latest;
  return <>
    <section className="hero wrap">
      <div className="hero-story"><p className="eyebrow">Không gian dành cho người yêu sách</p>
        <h1>Mỗi cuốn sách,<br/>một thế giới mới</h1>
        <p className="intro">Khám phá những câu chuyện tuyệt vời, những tri thức mới và tìm thấy cuốn sách dành riêng cho bạn.</p>
        <div className="hero-actions"><a className="button" href="/danh-muc-sach">Khám phá tủ sách</a><a href="/gioi-thieu">Tìm hiểu về An Nam Sách ↗</a></div>
        <div className="reader-note">01 — 06<i/>Một khởi đầu cho hành trình đọc</div>
      </div>
      <div className="hero-art">
        <picture><source media="(max-width: 680px)" srcSet="/art/hero-mobile.png"/><img src="/art/hero.png" width="704" height="520" alt="Góc đọc sách bên cửa sổ đầy nắng"/></picture>
        <div className="hero-ornament" aria-hidden="true"><DrumFace/></div>
      </div>
    </section>
    {banners.map(b=><a className="wrap store-banner" key={b.id} href={b.link}><img src={b.image} alt={b.title}/><h2>{b.title}</h2><p>{b.description}</p></a>)}
    {books.data?.some(b=>b.featured)&&<section className="wrap band"><SectionHeading title="Sách nổi bật"/><div className="shelf">
      {books.data.filter(b=>b.featured).slice(0,4).map(b=><Book key={b.id} book={b}/>)}</div></section>}
    <section className="categories band"><div className="wrap">
      <SectionHeading title="Khám phá thế giới sách"><small>Mỗi sở thích, một kệ sách riêng</small></SectionHeading>
      <Result state={topics} empty="Chưa có sách trong danh mục.">{rows => {
        const categories = new Map(rows.map(c=>[c.id,c]));
        return <div className="topics">{Array.from(categories, ([id,category],i) =>
          <a key={id} href={'/danh-muc-sach?'+new URLSearchParams({category:id})}>
            <img src={category.image||categoryArt(id)} alt="" width="200" height="120"/>
            <span><small>{String(i+1).padStart(2,'0')}</small>{category.name}<b aria-hidden="true">↗</b></span>
          </a>)}</div>;
      }}</Result>
    </div></section>
    <section id="sach-moi" className="new-books band white"><div className="wrap">
      <SectionHeading eyebrow="Trên kệ sách An Nam" title="Những trang sách mới"><a href="/sach-moi" aria-label="Xem tất cả sách mới">Xem tất cả　↗</a></SectionHeading>
      <Result state={releases} empty="Chưa có sách có ngày phát hành.">{rows=><div className="shelf">{rows.slice(0,4).map(book=><Book key={book.id} book={book}/>)}</div>}</Result>
    </div></section>
    <Picks source="personalized" title="Dành riêng cho bạn"/>
    <Picks source="trending" title="Sách đang thịnh hành"/>
    <section className="editorial band"><div className="wrap editorial-inner">
      <div className="editorial-print" aria-hidden="true"><span>Đọc chậm</span></div>
      <div><p className="eyebrow">Chúng tôi chọn cho bạn</p><h2>Chậm lại một chút,<br/>đọc thêm một trang.</h2>
        <p>Giữa những bộn bề thường nhật, hãy dành cho mình một khoảng lặng. Một cuốn sách hay, một tách trà ấm — đôi khi, hạnh phúc chỉ giản đơn như thế.</p>
        <a className="button light" href="/danh-muc-sach?goi-y=1">Khám phá tuyển chọn　↗</a></div>
    </div></section>
    <section id="goi-y" className="bestsellers band"><div className="wrap">
      <SectionHeading eyebrow="Được bạn đọc yêu thích" title="Những cuốn sách ở lại trong tim"><a href="/sach-ban-chay" aria-label="Xem tất cả sách bán chạy">Xem tất cả　↗</a></SectionHeading>
      <Result state={sales} empty="Chưa có sách bán ra trong tháng này.">{rows=><div className="shelf">{rows.slice(0,4).map((b,i)=><Book key={b.id} book={b} rank={i+1}/>)}</div>}</Result>
    </div></section>
    <section id="tin-sach" className="journal band white"><div className="wrap">
      <SectionHeading eyebrow="Câu chuyện sau những trang sách" title="Góc nhỏ dành cho người đọc"><a href="/tin-sach" aria-label="Xem tất cả tin sách">Xem tất cả　↗</a></SectionHeading>
      <div className="journal-grid">{stories.map((story,i)=><article key={story.slug}>
        <a className={'journal-print print-'+i} style={story.cover?{backgroundImage:'url('+story.cover+')',backgroundSize:'cover'}:{}} href={articleUrl(story)} aria-label={story.title}>{story.tag}</a>
        <p className="eyebrow">{story.tag}</p><h3><a href={articleUrl(story)}>{story.title}</a></h3><p>{story.summary}</p>
      </article>)}</div>
    </div></section>
    <Picks source="discover" title="Có thể bạn sẽ thích"/>
    <Picks source="recently-viewed" title="Tiếp tục khám phá"/>
    <section className="newsletter band"><div className="wrap">
      <div><h2>Một lá thư nhỏ, một thế giới mới</h2><p>Nhận gợi ý sách hay, chuyện đọc thú vị và ưu đãi dành riêng cho bạn.</p></div>
      <form onSubmit={e=>{e.preventDefault();const email=new FormData(e.currentTarget).get('email');
        window.location.href='mailto:AnNam@booknest.vn?subject='+encodeURIComponent('Đăng ký thư sách')+'&body='+encodeURIComponent('Tôi muốn nhận thư sách tại '+email);}}>
        <div><input aria-label="Địa chỉ email của bạn" type="email" name="email" placeholder="Địa chỉ email của bạn" required/><button>Đăng ký　↗</button></div>
        <small>Gửi yêu cầu đăng ký qua email.</small>
      </form>
    </div></section>
  </>;
}

const featured = {
  name:'Nhà Giả Kim', author:'Paulo Coelho', category:{name:'Văn học nước ngoài'}, categoryId:'van-hoc',
  description:'Một hành trình đi tìm kho báu, cũng là hành trình lắng nghe trái tim. Cùng chàng chăn cừu Santiago băng qua sa mạc để khám phá ước mơ, tình yêu và ý nghĩa của hạnh phúc.'
};
const featuredSpecs = [['Nhà xuất bản','Nhã Nam'],['Năm xuất bản','2020'],['Số trang','228 trang'],['Kích thước','13 × 20,5 cm'],['Ngôn ngữ','Tiếng Việt'],['Hình thức','Bìa mềm']];
const introduction = [
  'Nhà Giả Kim kể về Santiago, chàng chăn cừu xứ Andalusia lên đường tìm kho báu nơi những kim tự tháp Ai Cập sau một giấc mơ lặp lại. Rời xa những điều quen thuộc, cậu bước vào một thế giới đầy thử thách và những cuộc gặp gỡ bất ngờ.',
  'Từ cửa hàng pha lê đến sa mạc mênh mông, mỗi chặng đường đều dạy Santiago cách nhận ra những dấu hiệu của cuộc sống và lắng nghe tiếng nói của trái tim. Cuộc kiếm tìm dần trở thành hành trình khám phá bản thân, lòng can đảm và điều mình thực sự khao khát.',
  'Bằng lối kể giản dị, giàu chất thơ, Paulo Coelho gửi đến người đọc một câu chuyện về niềm tin và ước mơ — một cuốn sách để đọc chậm, suy ngẫm và trở lại ở những thời điểm khác nhau trong đời.'
];
function Related({ id }) {
  const list=useLoad('/products'), [quick,setQuick]=useState(null);
  return <section className="related band white"><div className="wrap">
    <SectionHeading title="Có thể bạn cũng thích"><small>Thêm một cuốn sách, thêm một thế giới.</small></SectionHeading>
    <Result state={list}>{rows=><div className="shelf">{rows.filter(b=>b.id!==id).slice(0,4).map(book=><div className="related-card" key={book.id}>
      <Book book={book}/><button className="preview-button" onClick={()=>setQuick(book)}>Xem nhanh</button>
    </div>)}</div>}</Result>
    {quick && <QuickView book={quick} close={()=>setQuick(null)}/>}
  </div></section>;
}
function ReaderReviews({id,user}){
  const reviews=useLoad('/reviews/'+id),action=useAction();
  return <section className="wrap band"><h2>Đánh giá từ bạn đọc</h2>
    <Result state={reviews} empty="Chưa có đánh giá.">{rows=>rows.map(r=><article key={r.id}><strong>{r.user.name} · {'★'.repeat(r.stars)}</strong>
      <p>{r.content}</p>{r.reply&&<blockquote>{r.reply}</blockquote>}</article>)}</Result>
    {user?.role==='customer'&&<form onSubmit={e=>{e.preventDefault();const form=e.currentTarget;
      action.run(async()=>{await api('/reviews/'+id,'POST',{stars:Number(form.elements.stars.value),content:form.elements.content.value});
        form.reset();reviews.retry();return 'Đã gửi đánh giá chờ duyệt.'})}}>
      <select name="stars" aria-label="Số sao">{[5,4,3,2,1].map(n=><option key={n} value={n}>{n} sao</option>)}</select>
      <textarea name="content" aria-label="Đánh giá" maxLength={2000} required/><button disabled={action.busy}>Gửi đánh giá</button><p role="status">{action.message}</p>
    </form>}</section>
}
function ProductInfo({ p, user, onChange, lookup }) {
  const action = useAction(), [quantity,setQuantity]=useState(1), [zoom,setZoom]=useState(false);
  const [photo,setPhoto]=useState(null);
  const featuredBook=!p.id && p.name.toLocaleLowerCase('vi')==='nhà giả kim' && p.author.toLocaleLowerCase('vi')==='paulo coelho';
  const event=useRef(crypto.randomUUID()), addId=useRef(null);
  useEffect(()=>{
    if(p.id)track('view_product',{eventId:event.current,productId:p.id});
  },[p.id]);
  function updateQty(value) { setQuantity(value); addId.current=null; }
  async function add(buyNow) {
    if (!user) { go('/dang-nhap?next='+encodeURIComponent('/sach/'+p.id)); return; }
    addId.current ??= crypto.randomUUID();
    await api('/cart/'+encodeURIComponent(p.id),'POST',{quantity:Number(quantity),eventId:addId.current});
    addId.current=null;
    sessionStorage.removeItem('checkout-'+user.id);
    onChange();
    if (buyNow) go('/thanh-toan');
    return 'Đã thêm vào giỏ.';
  }
  return <>
    <div className="breadcrumb wrap"><a href="/">Trang chủ</a>　/　<a href="/danh-muc-sach">{p.category?.name}</a>　/　Chi tiết sách</div>
    <section className="product wrap">
      <div className="gallery"><div className={'gallery-stage'+(zoom?' zoom':'')}><Cover book={photo?{...p,coverUrl:photo}:p}/></div>
        <div className="thumbnails">{['Bìa sách','Cận cảnh'].map((label,i)=><button key={label} aria-pressed={zoom===Boolean(i)} onClick={()=>{setPhoto(null);setZoom(Boolean(i))}}>
          <span><Cover book={p}/></span>{label}</button>)}{p.gallery?.map((url,i)=><button key={i} onClick={()=>setPhoto(url)}><img height="48" loading="lazy" src={url} alt={'Ảnh '+(i+1)}/></button>)}</div></div>
      <div className="purchase"><p className="eyebrow">{p.category?.name}</p><h1>{p.name}</h1>
        <p>{p.author}{featuredBook && <span className="meta">　 |　 Nhà xuất bản: Nhã Nam</span>}</p>
        <div className="availability">
          {p.id && <span>{p.stock?'Còn '+p.stock+' cuốn':'Hết hàng'}</span>}</div>
        {p.id && <div className="price-line"><strong className="detail-price">{money(p.price)}</strong>
          {p.listPrice>p.price && <><del>{money(p.listPrice)}</del><small>−{Math.round(100*(1-p.price/p.listPrice))}%</small></>}</div>}<p className="meta">{p.details?.summary||p.description}</p>
        {featuredBook && <p>Hình thức　 <span className="edition">Bìa mềm</span></p>}
        {p.id ? <form onSubmit={e=>{e.preventDefault();action.run(()=>add(e.nativeEvent.submitter?.value==='buy'));}}>
          <div className="quantity"><label htmlFor="book-qty">Số lượng</label><div>
            <button type="button" aria-label="Giảm số lượng" disabled={quantity<=1} onClick={()=>updateQty(Number(quantity)-1)}>−</button>
            <input id="book-qty" type="number" min="1" max={Math.min(p.stock||1,999)} value={quantity} onChange={e=>updateQty(e.target.value)} required/>
            <button type="button" aria-label="Tăng số lượng" disabled={quantity>=Math.min(p.stock,999)} onClick={()=>updateQty(Number(quantity)+1)}>+</button></div>
            {user ? <FavoriteButton key={user.id} id={p.id}/> :
              <a className="favorite" href={'/dang-nhap?'+new URLSearchParams({next:'/sach/'+p.id})}><Heart/> Yêu thích</a>}</div>
          <div className="purchase-buttons"><button disabled={action.busy||!p.stock}>Thêm vào giỏ hàng</button><button className="secondary" value="buy" disabled={action.busy||!p.stock}>Mua ngay</button></div>
        </form> : lookup?.error ? <Result state={lookup}/> : <p className="notice">{lookup?.data?'Cuốn sách này chưa có trong danh mục đang bán.':'Đang kiểm tra danh mục…'}　<a href="/danh-muc-sach">Xem tủ sách</a></p>}
        <p role="status">{action.message}</p><small>Gói ghém cẩn thận, để mỗi cuốn sách đến tay bạn thật trọn vẹn.</small>
      </div>
    </section>
    <div className="wrap"><div className="promises">{['Sách chính hãng, trao gửi an tâm','Đóng gói kỹ lưỡng từng cuốn sách','Hỗ trợ đổi trả khi sách bị lỗi'].map((s,i)=><span key={s}><i>0{i+1}</i>{s}</span>)}</div></div>
    <section className="description white band"><div className="wrap"><p className="eyebrow">Giữa những trang sách</p>
      <div className="description-grid"><div><h2>Giới thiệu sách</h2>
        {featuredBook ? <><h3>Đôi khi, kho báu quý giá nhất<br/>là điều ta tìm thấy trong chính mình.</h3>{introduction.map(t=><p key={t}>{t}</p>)}</> : <p>{p.description}</p>}</div>
        <aside><h3>Thông tin sách</h3><dl>{[['Tác giả',p.author],...(featuredBook?featuredSpecs:[['Thể loại',p.category?.name],['Mã sách',p.id],['ISBN',p.isbn],['Nhà xuất bản',p.publisher?.name],['Nhà cung cấp',p.supplier?.name],['Năm xuất bản',p.details?.year],['Số trang',p.details?.pages],['Trọng lượng (g)',p.details?.weight],['Kích thước',p.details?.dimensions],['Ngôn ngữ',p.details?.language],['Loại bìa',p.details?.binding]])].filter(([,value])=>value).map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl></aside></div>
    </div></section>
    {p.id?<ReaderReviews id={p.id} user={user}/>:null}{p.id?<><Picks source={'similar/'+p.id} title="Sách tương tự"/><Picks source={'author/'+p.id} title="Cùng tác giả"/><Picks source={'frequently-bought-together?bookId='+p.id} title="Người mua cuốn này cũng mua"/></>:<Related/>}
  </>;
}
export function FeaturedDetail(props) {
  const lookup=useLoad('/products?'+new URLSearchParams({q:featured.name}));
  const match=lookup.data?.find(b=>b.name.toLocaleLowerCase('vi')==='nhà giả kim' && b.author.toLocaleLowerCase('vi')==='paulo coelho');
  return <ProductInfo key={match?.id || 'featured'} p={match || featured} lookup={lookup} {...props}/>;
}
export function Detail({ id, ...props }) {
  const product = useLoad('/products/' + encodeURIComponent(id));
  return <Result state={product}>{p=><ProductInfo key={p.id} p={p} {...props}/>}</Result>;
}
