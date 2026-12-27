import { db } from './store.js';
import { hashPassword } from '../src/security.js';
import { fixture, END } from './fixture.js';
const full = process.argv.includes('--full');
const password = process.env.DEMO_PASSWORD;
if (!password || password.length < 10) throw Error('Đặt DEMO_PASSWORD dài ít nhất 10 ký tự trước khi seed.');
const data = fixture({ full, end: process.env.DEMO_END || END });
const passwordHash = await hashPassword(password);
try {
  if(await db.product.count({where:{source:'FAHASA'}})) throw Error('Đã có dữ liệu FAHASA. Chỉ nạp demo trong database thử riêng.');
  await db.$transaction(async tx => {
    await tx.category.createMany({ data: data.categories, skipDuplicates: true });
    await tx.product.createMany({ data: data.products.map(p=>({...p,source:'DEMO',sourceId:p.id})), skipDuplicates: true });
    // Backfill only matching demo titles that were seeded before release dates existed.
    const undated = await tx.product.findMany({ where: { releasedAt: null }, select: { id: true, name: true } });
    const samples = new Map(data.products.map(p => [p.id, p]));
    for (const row of undated) {
      const sample = samples.get(row.id);
      if (sample?.name === row.name) await tx.product.updateMany({
        where: { id: row.id, releasedAt: null }, data: { releasedAt: sample.releasedAt },
      });
    }
    await tx.user.createMany({ data: [...data.users.map(u => ({ ...u, passwordHash })), { id: 'demo-admin',
        name: 'Quản trị', email: 'admin@demo.test', passwordHash, role: 'super_admin' }], skipDuplicates: true });
    await tx.$executeRaw`INSERT INTO "Author"(id,name) SELECT DISTINCT md5(author),author FROM "Product" WHERE source='DEMO' ON CONFLICT DO NOTHING`;
    await tx.$executeRaw`INSERT INTO "_AuthorToProduct"("A","B") SELECT a.id,p.id FROM "Product" p JOIN "Author" a ON a.name=p.author
      WHERE p.source='DEMO' AND NOT EXISTS (SELECT 1 FROM "_AuthorToProduct" x WHERE x."B"=p.id) ON CONFLICT DO NOTHING`;
    const orderRows = data.orders.map(({ items, ...o }) => ({ ...o, payment: o.status === 'completed' ? 'paid' : 'unpaid' }));
    const lines = data.orders.flatMap(o => o.items.map(i => ({ ...i, orderId: o.id })));
    if (orderRows.length) {
      await tx.order.createMany({ data: orderRows, skipDuplicates: true });
      await tx.orderItem.createMany({ data: lines, skipDuplicates: true });
      // Ghi impression trước các click tham chiếu tới nó, kể cả khi ORM chia lô.
      const groups = [data.events.filter(e => !e.impressionId), data.events.filter(e => e.impressionId)];
      for (const group of groups) {
        for (let i = 0; i < group.length; i += 250) {
          await tx.event.createMany({data: group.slice(i, i + 250), skipDuplicates: true});
        }
      }
    }
  }, { timeout: 120000 });
  console.log('Đã seed', full ? 'bộ mô phỏng' : 'danh mục cơ sở', '· Sách:', await db.product.count(), '· Sự kiện:', await db
    .event.count());
} finally { await db.$disconnect(); }
