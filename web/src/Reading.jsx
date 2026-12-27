import React, {useContext} from 'react';
import ArticleBody from './ArticleBody.jsx';
export const Shop = React.createContext({config:{},posts:[],banners:[]});
export function useStories(){
  const {posts}=useContext(Shop);
  return posts.map(p=>({...p,date:new Date(Date.parse(p.createdAt)+25200000).toISOString().slice(0,10),
    cover:p.image?.startsWith('/api/media/') ? p.image : null,
    image:p.image?.startsWith('/art/') ? p.image.slice(5,-4) : 'hero'}));
}

export const articleUrl = story => '/tin-sach/' + story.slug;
function StoryMeta({ story }) {
  return <p className="story-meta">{story.tag}　·　<time dateTime={story.date}>{story.date.split('-').reverse().join('/')}</time></p>;
}
function StoryCard({ story, featured }) {
  return <article className={featured ? 'lead-story' : 'news-card'}>
    <a href={articleUrl(story)} aria-label={story.title}><img src={story.cover||'/art/'+story.image+'.png'} alt=""/></a>
    <div><StoryMeta story={story}/><h2><a href={articleUrl(story)}>{story.title}</a></h2>
      <p>{story.summary}</p>{featured && <a className="button" href={articleUrl(story)}>Đọc bài nổi bật</a>}</div>
  </article>;
}
export function Journal({ slug }) {
  const stories=useStories();
  if (!stories.length) return <><h1>Tin sách</h1><p className="notice">Chưa có bài viết được xuất bản.</p></>;
  if (slug) {
    const story = stories.find(item => item.slug === slug);
    if (!story) return <p className="notice">Không tìm thấy bài viết. <a href="/tin-sach">Về Tin sách</a></p>;
    return <article className="reading-column"><a className="back-link" href="/tin-sach">← Tin sách</a>
      <StoryMeta story={story}/><h1>{story.title}</h1><p className="intro">{story.summary}</p>
      <title>{story.seoTitle||story.title}</title><meta name="description" content={story.seoDescription||story.summary}/>
      <img src={story.cover||'/art/'+story.image+'.png'} alt=""/><ArticleBody content={story.content}/></article>;
  }
  return <><h1>Tin sách</h1><StoryCard story={stories[0]} featured/>
    <section className="more-news"><h2>Góc nhỏ dành cho người đọc</h2><div className="news-grid">
      {stories.slice(1).map(story=><StoryCard key={story.slug} story={story}/>)}</div></section></>;
}
export function About() {
  return <article className="about-page">
    <div className="about-intro"><div><h1>Giới thiệu An Nam Sách</h1><p className="intro">An Nam Sách là nơi bạn tìm được cuốn tiếp theo cho tủ sách của mình, dù vừa bắt đầu đọc hay đã có một tác giả thân quen.</p></div>
      <img src="/art/hero.png" alt="Góc đọc sách bên cửa sổ của An Nam Sách"/></div>
    <div className="reading-column"><h2>Chúng mình chọn sách thế nào?</h2>
      <p>Khi mở một cuốn sách, chúng mình đọc thử giọng kể, xem cách tác giả triển khai ý tưởng và nghĩ đến người sẽ cầm cuốn ấy. Một tập truyện có thể được chọn vì cuộc đối thoại khiến người đọc nhớ mãi. Một cuốn khoa học có thể bắt đầu từ câu hỏi rất gần với đời sống.</p>
      <h2>Tìm sách theo sở thích</h2><p>Nếu đã biết mình muốn gì, bạn có thể tìm tên tác giả, chọn thể loại và khoảng giá trong danh mục. Muốn gặp một giọng văn lạ, hãy ghé kệ <a href="/sach-moi">Sách mới</a>. Muốn biết bạn đọc khác đang chọn gì, mở bảng <a href="/sach-ban-chay">Sách bán chạy</a>.</p>
      <a className="button" href="/danh-muc-sach">Khám phá tủ sách</a></div></article>;
}
