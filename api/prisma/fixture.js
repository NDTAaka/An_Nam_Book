import { pathToFileURL } from 'node:url';

export const SEED = 20261121;
export const END = '2026-11-21T00:00:00Z';
export const categories = [
  ['van-hoc', 'Văn học', 'Mùa gió qua phố', 'Nguyễn An', 'Truyện ngắn về ký ức, gia đình và những chuyến trở về.'],
  ['cong-nghe', 'Công nghệ', 'Dữ liệu quanh ta', 'Trần Minh',
    'Thuật toán, lập trình và cách tổ chức dữ liệu qua bài tập thực hành.'
  ],
  ['lich-su', 'Lịch sử', 'Dọc miền di sản', 'Lê Chi', 'Khảo cứu di tích và đời sống cư dân qua các triều đại.'],
  ['tu-nhien', 'Khoa học', 'Nhịp thở của rừng', 'Phạm Hà', 'Quan sát sinh thái, các loài cây và chu trình của tự nhiên.'],
  ['doi-song', 'Đời sống', 'Bữa cơm theo mùa', 'Vũ Lam', 'Kinh nghiệm nấu ăn, chăm sóc căn bếp và lựa chọn thực phẩm.'],
];
const otherTitles = ['Qua ô cửa nhỏ', 'Từ ý tưởng đến ứng dụng', 'Dấu xưa còn lại', 'Nhìn lên bầu trời', 'Một góc vườn nhà'];
export function fixture({ full = true, end = END, seed = SEED } = {}) {
  let state = seed;

  function random() { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 4294967296; }
  const products = Array.from({ length: full ? 200 : 10 }, (_, i) => {
    const [categoryId, , title, author, description] = categories[i % 5];
    const volume = Math.floor(i / 10) + 1;
    const base = i % 10 < 5 ? title : otherTitles[i % 5];
    return { id: 'S' + String(i + 1).padStart(3, '0'), name: volume === 1 ? base : base + ' · Tập ' + volume, author,
      description, categoryId, releasedAt: new Date(Date.parse(end) - (i * 17 % 365) * 86400000).toISOString().slice(0,10) + 'T00:00:00.000Z',
      price: 80000 + i % 8 * 5000, stock: 20 + i % 9, visible: true };
  });
  const users = Array.from({ length: full ? 100 : 3 }, (_, i) => ({ id: 'reader-' + i, name: ['An', 'Minh', 'Khách mới'][i] ||
      'Bạn đọc ' + i, email: 'ban' + i + '@demo.test' }));
  const events = [],
    orders = [];
  if (full) {
    const start = Date.parse(end) - 1000 * 3600000;
    if (!Number.isFinite(start)) throw Error('DEMO_END cần là thời điểm ISO.');
    for (let s = 0; s < 1000; s++) {
      // Giữ tài khoản thứ ba chưa có lịch sử để trình diễn khởi đầu lạnh.
      const u = s % 99 < 2 ? s % 99 : s % 99 + 1;
      const userId = users[u].id,
        sessionId = 'sim-session-' + s;
      const cat = random() < 0.86 ? u % 5 : Math.floor(random() * 5);
      const product = products[cat + 5 * Math.floor(random() ** 1.6 * 40)];
      const view = products[cat + 5 * Math.floor(random() * 40)];
      const cart = random() < 0.7,
        purchase = cart && random() < 0.72;
      const types = ['impression', random() < 0.32 ? 'click' : 'view_product', 'view_product', cart ? 'add_to_cart' :
        'view_product', purchase ? 'purchase' : 'view_product'
      ];
      for (let j = 0; j < 5; j++) {
        const id = 'sim-event-' + s + '-' + j,
          type = types[j],
          at = new Date(start + s * 3600000 + j * 60000).toISOString();
        const e = { id, type, sessionId, userId, at, productId: j === 1 && type !== 'click' ? view.id : product.id };
        if (type === 'impression' || type === 'click') { e.version = 'popular-v1';
          e.position = 1; }
        if (type === 'click') e.impressionId = 'sim-event-' + s + '-0';
        if (type === 'purchase') {
          e.orderId = 'sim-order-' + s;
          orders.push({ id: e.orderId, userId, requestId: e.orderId, recipient: users[u].name, phone: '0900000000',
            address: 'Địa chỉ mô phỏng', status: 'completed', total: product.price, createdAt: at, items: [
            { productId: product.id, title: product.name, quantity: 1, price: product.price }] });
          delete e.productId;
        }
        events.push(e);
      }
    }
  }
  return { seed, end, categories: categories.map(([id, name]) => ({ id, name })), products, users, events, orders };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) console.log(JSON.stringify(fixture()));
