import React, {useContext} from 'react';
export const Shop = React.createContext({config:{},posts:[],banners:[]});
export function useStories(){
  const {posts}=useContext(Shop);
  return [...posts.map(p=>({...p,date:p.createdAt.slice(0,10),cover:p.image,image:'hero',paragraphs:p.content.split('\n')})),
    ...stories.filter(s=>!posts.some(p=>p.slug===s.slug))];
}

export const stories = [
  {
    slug: 'khoang-lang-giua-nhung-ngay-voi-va', title: 'Tìm một khoảng lặng giữa những ngày vội vã',
    tag: 'Nhịp đọc chậm', date: '2026-11-20', image: 'hero',
    summary: 'Một góc ngồi quen, một cuốn sách hay. Bắt đầu thói quen đọc từ những điều thật nhỏ.',
    paragraphs: [
      'Trên bậu cửa có một vệt nắng vừa đủ rộng để đặt cuốn sách. Bạn ngồi xuống khi ấm nước còn chưa sôi. Đọc hết hai trang, đánh dấu ở một câu mình thích. Một buổi đọc có thể ngắn như thế.',
      'Hãy để cuốn đang đọc ở nơi bạn vẫn dừng chân mỗi ngày. Khi chỉ có vài phút, một truyện ngắn hay một đoạn tản văn cũng đủ để bạn theo trọn một ý nghĩ. Nếu một câu làm bạn chậm lại, thử chép nó lên mặt sau tấm thẻ đánh dấu.',
      'Ngày hôm sau, mở lại đúng câu ấy. Có khi điều khiến ta muốn đọc tiếp chỉ là tò mò xem nhân vật sẽ nói gì sau một khoảng im lặng.',
    ],
  },
  {
    slug: 'sach-cho-mot-cuoi-tuan-diu-dang', title: 'Những cuốn sách cho một cuối tuần dịu dàng',
    tag: 'Gợi ý cuối tuần', date: '2026-11-14', image: 'literature',
    summary: 'Gấp lại những lo toan, mở ra những câu chuyện giúp bạn tìm về với chính mình.',
    paragraphs: [
      'Trước khi chọn sách cho ngày nghỉ, thử tự hỏi bạn muốn ở đâu trong vài giờ tới. Trong căn bếp thơm mùi rau mới, trên chuyến tàu qua miền đất lạ, hay dưới tán cây của một khu rừng?',
      'Nếu thích một buổi sáng thong thả, hãy đọc vài trang về đời sống hoặc thiên nhiên. Buổi chiều dài hơn có thể dành cho một truyện vừa. Đọc thử trang đầu của hai cuốn rồi chọn giọng kể khiến bạn muốn lật sang trang thứ hai.',
      'Cuối buổi, để lại một mảnh giấy ghi tên chương mình thích. Lần sau khi cần một khoảng nghỉ, bạn đã có sẵn nơi để trở về.',
    ],
  },
  {
    slug: 'mot-cuon-sach-de-se-chia', title: 'Một cuốn sách hay xứng đáng được sẻ chia',
    tag: 'Văn hóa đọc', date: '2026-11-07', image: 'arts',
    summary: 'Để mỗi câu chuyện được đi xa hơn, từ kệ sách của bạn đến trái tim một người khác.',
    paragraphs: [
      'Một món quà đôi khi bắt đầu bằng câu nói tình cờ: người bạn cùng bàn muốn trồng cây, chị gái nhớ căn bếp cũ, hoặc bố đang tìm lại tên một con phố. Những chi tiết ấy là gợi ý chọn sách rất riêng.',
      'Khi tìm được cuốn phù hợp, hãy kẹp vào đó một lá thư ngắn. Kể vì sao một trang sách làm bạn nhớ đến người nhận. Một lời đề tặng cụ thể khiến cả cuốn sách trở thành phần tiếp theo của cuộc trò chuyện.',
      'Vài tuần sau, có thể hỏi người nhận về một nhân vật, một bức tranh hay một món ăn trong sách. Biết đâu từ hai cách đọc lại nảy ra câu chuyện thứ ba.',
    ],
  },
];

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
  if (slug) {
    const story = stories.find(item => item.slug === slug);
    if (!story) return <p className="notice">Không tìm thấy bài viết. <a href="/tin-sach">Về Tin sách</a></p>;
    return <article className="reading-column"><a className="back-link" href="/tin-sach">← Tin sách</a>
      <StoryMeta story={story}/><h1>{story.title}</h1><p className="intro">{story.summary}</p>
      <title>{story.seoTitle||story.title}</title><meta name="description" content={story.seoDescription||story.summary}/>
      <img src={story.cover||'/art/'+story.image+'.png'} alt=""/>{story.paragraphs.map((t,i)=><p key={i}>{t}</p>)}</article>;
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
