import { db } from '../api/prisma/store.js';
import { randomUUID } from 'node:crypto';
import { hashPassword } from '../api/src/security.js';
import assert from 'node:assert/strict';

const env = process.env;
assert(/^\/ans_sim_\d+$/.test(new URL(env.DATABASE_URL).pathname), 'Chỉ dùng database ans_sim_<số> riêng');
const books = +(env.SIM_BOOKS || 1000),
  users = +(env.SIM_USERS || 2000),
  events = +(env.SIM_EVENTS || 100000),
  orders = +(env.SIM_ORDERS || 10000),
  seed = +(env.SIM_SEED || 1701);
assert(
  [books, users, orders, events, seed].every((n) => Number.isSafeInteger(n) && n > 0) &&
    books >= 10 &&
    events >= orders * 6,
);
const end = Date.parse(env.SIM_END || '2026-12-17T00:00:00+07:00'),
  day = 86400000,
  begin = end - 365 * day;
let state = seed;
const random = () => (state = (Math.imul(1664525, state) + 1013904223) >>> 0) / 4294967296;
const int = (n) => Math.floor(random() * n);
const topics = [
  'Văn học',
  'Lịch sử',
  'Kinh tế',
  'Marketing',
  'Giáo dục',
  'Thiếu nhi',
  'Tâm lý',
  'Khoa học',
  'Kỹ năng',
  'Nghệ thuật',
];
const categories = topics.map((name, i) => ({ id: 'C' + i, name }));
const products = Array.from({ length: books }, (_, i) => ({
  id: 'T' + i,
  name: topics[i % 10] + ' · ' + ['Góc nhìn', 'Hành trình', 'Cẩm nang', 'Khám phá'][int(4)] + ' ' + i,
  author: 'Tác giả ' + int(120),
  categoryId: 'C' + (i % 10),
  description: 'Chủ đề ' + topics[i % 10] + ' và ' + topics[int(10)],
  price: 50000 + int(36) * 5000,
  stock: 100,
  visible: true,
  createdAt: new Date(begin - day),
}));
const passwordHash = await hashPassword(randomUUID());
const readers = Array.from({ length: users }, (_, i) => {
  const fresh = i % 10 === 0,
    lapsed = i % 10 === 1;
  const start = fresh ? 330 + int(30) : int(120);
  return {
    start,
    until: lapsed ? 180 : 365,
    topic: int(10),
    budget: int(4),
    user: {
      id: 'U' + i,
      createdAt: new Date(begin + start * day),
      email: 'reader-' + i + '@example.invalid',
      name: 'Độc giả ' + i,
      passwordHash,
    },
  };
});
async function insert(model, rows) {
  for (let i = 0; i < rows.length; i += 800) await model.createMany({ data: rows.slice(i, i + 800) });
}
try {
  await db.$transaction(
    async (tx) => {
      assert.equal(
        (await tx.user.count()) + (await tx.product.count()) + (await tx.event.count()),
        0,
        'Cần database mới, chưa có dữ liệu',
      );
      await insert(tx.category, categories);
      await insert(tx.product, products);
      await insert(
        tx.user,
        readers.map((r) => r.user),
      );
      const sales = [],
        lines = [],
        logs = [],
        likes = new Map();
      let n = 0;
      while (logs.length < events) {
        const buy = n < orders,
          reader = readers[Math.floor(users * (buy ? random() ** 1.7 : random()))],
          userId = reader.user.id;
        const sessionId = 'S' + n++;
        let offset = reader.start + int(reader.until - reader.start);
        if (offset < 300 && reader.until === 365 && random() < 0.2) offset = 320 + int(44);
        const stamp = begin + offset * day + (7 + int(16)) * 3600000 + int(3000000);
        const topic = random() < 0.65 ? reader.topic : offset > 330 && random() < 0.4 ? 5 : int(10);
        const p = products[topic + 10 * Math.floor(random() ** 1.8 * Math.floor(books / 10))];
        function add(type, productId = null, orderId = null) {
          if (logs.length < events)
            logs.push({
              id: 'E' + logs.length,
              sessionId,
              userId,
              productId,
              orderId,
              type,
              at: new Date(stamp + (logs.length % 100000) * 1 + step++ * 12000),
              source: 'simulation',
              device: n % 3 ? 'mobile' : 'desktop',
            });
        }
        let step = 0;
        add('session_start');
        add('visit');
        add('view_product', p.id);
        if (buy) {
          const id = 'O' + n,
            quantity = 1 + int(1 + reader.budget),
            cancel = random() < 0.08;
          add('add_to_cart', p.id);
          add('checkout');
          add('purchase', null, id);
          const sale = {
            id,
            requestId: id,
            userId,
            recipient: 'Mô phỏng',
            phone: '',
            address: 'Mô phỏng',
            createdAt: logs.at(-1).at,
            status: cancel ? 'cancelled' : 'completed',
            payment: cancel ? 'unpaid' : 'paid',
            total: quantity * p.price,
          };
          sales.push(sale);
          function line(book, q) {
            lines.push({
              orderId: id,
              productId: book.id,
              quantity: q,
              price: book.price,
              title: book.name,
              categoryName: topics[+book.categoryId.slice(1)],
              lineDiscount: 0,
            });
          }
          line(p, quantity);
          if (random() < 0.22) {
            const extra = products[int(books)];
            if (extra.id !== p.id) {
              line(extra, 1);
              sale.total += extra.price;
            }
          }
        } else if (random() < 0.5) add('add_to_cart', p.id);
        else if (int(2) === 0) {
          add('favorite', p.id);
          likes.set(userId + '-' + p.id, { userId, productId: p.id });
        }
      }
      await insert(tx.order, sales);
      await insert(tx.orderItem, lines);
      await insert(tx.event, logs);
      await insert(tx.favorite, [...likes.values()]);
      await tx.researchRun.create({
        data: { kind: 'simulation', status: 'done', config: { books, users, events, orders, seed, end } },
      });
    },
    { timeout: 300000 },
  );
  console.log('Mô phỏng', {
    seed,
    books: await db.product.count(),
    users: await db.user.count(),
    events: await db.event.count(),
    orders: await db.order.count(),
  });
} finally {
  await db.$disconnect();
}
