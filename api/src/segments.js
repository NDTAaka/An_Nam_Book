import { db } from '../prisma/store.js';
import { ai } from './research.js';
import { period, audit, paging } from './operations.js';
import { fail } from './security.js';
const names = {
  champions: 'Khách hàng nổi bật',
  loyal: 'Trung thành',
  potential: 'Có tiềm năng trung thành',
  new: 'Khách mới',
  promising: 'Triển vọng',
  attention: 'Cần quan tâm',
  risk: 'Có nguy cơ rời bỏ',
  cannot_lose: 'Giá trị cao cần giữ',
  hibernating: 'Ngủ đông',
  lost: 'Đã rời xa',
  none: 'Chưa từng mua',
  inactive: 'Không mua trong kỳ',
};
export async function segment(query, user) {
  const { gte, lt } = period(query),
    end = new Date(Math.min(+lt, Date.now()));
  if (gte >= end) fail(400, 'Chọn kỳ phân tích đã bắt đầu.');
  const rows = await db.$queryRaw`
 SELECT u.id,(${new Date(+end - 1)}::timestamptz AT TIME ZONE 'Asia/Ho_Chi_Minh')::date-
   (max(o."createdAt") AT TIME ZONE 'Asia/Ho_Chi_Minh')::date recency,
   count(o.id) FILTER(WHERE o."createdAt">=${gte})::int frequency,
   coalesce(sum(o.total-o."shippingFee"+o."shippingDiscount") FILTER(WHERE o."createdAt">=${gte}),0)::float8 monetary
 FROM "User" u LEFT JOIN "Order" o ON u.id=o."userId" AND o.status='completed' AND o.payment='paid' AND o."createdAt"<${end}
 WHERE u.role='customer' AND (u."createdAt" IS NULL OR u."createdAt"<${end}) GROUP BY u.id ORDER BY u.id`;
  const active = rows.filter((r) => r.frequency);
  const rules = process.env.RFM_RULES ? JSON.parse(process.env.RFM_RULES) : undefined;
  const { members, ...result } = await ai(
    'segments',
    { rules, rows: active.map((r) => [r.recency, r.frequency, r.monetary]) },
    60000,
  );
  if (members.length !== active.length) fail(503, 'Kết quả phân nhóm không hợp lệ.');
  let i = 0;
  const data = rows.map(({ id, ...values }) => {
    const { segment, cluster, ...scores } = values.frequency
      ? members[i++]
      : { segment: values.recency == null ? 'none' : 'inactive', cluster: null };
    return { userId: id, segment, cluster, scores: { ...scores, ...values } };
  });
  const groups = Object.entries(names).map(([id, name]) => {
    const set = data.filter((x) => x.segment === id);
    return {
      id,
      name,
      count: set.length,
      amount: set.reduce((s, v) => s + v.scores.monetary, 0),
      orders: set.reduce((s, v) => s + v.scores.frequency, 0),
    };
  });
  return db.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(732146)`;
      const run = await tx.researchRun.create({
        data: {
          kind: 'segments',
          config: { gte, end, rules: rules || 'default' },
          result: { ...result, groups },
          status: 'done',
          finishedAt: new Date(),
        },
      });
      for (let k = 0; k < data.length; k += 500) {
        await tx.$executeRaw`INSERT INTO "SegmentMember" ("userId",segment,cluster,scores,"runId")
    SELECT "userId",segment,cluster,scores,${run.id} FROM jsonb_to_recordset(${JSON.stringify(data.slice(k, k + 500))}::jsonb)
    AS s("userId" text,segment text,cluster int,scores jsonb)
    ON CONFLICT ("userId") DO UPDATE SET segment=excluded.segment,cluster=excluded.cluster,scores=excluded.scores,"runId"=excluded."runId"`;
      }
      if (user) await audit(tx, user, 'Phân nhóm RFM', run.id);
      return { id: run.id, count: rows.length, ...result, groups };
    },
    { timeout: 30000 },
  );
}
export function installSegments(api) {
  api.post('/admin/customer-segments', async (req, res) => res.json(await segment(req.body, req.user)));
  api.get('/admin/customer-segments', async (req, res) => {
    const run = await db.researchRun.findFirst({
      where: { kind: 'segments' },
      orderBy: { createdAt: 'desc' },
      omit: { artifact: true },
    });
    if (!run) return res.json({ groups: [] });
    if (req.query.summary === '1') return res.json({ groups: run.result.groups });
    const group = String(req.query.segment || '');
    const where = { runId: run.id, ...(group ? { segment: group } : {}) };
    const [members, total, points, interests, genres] = await Promise.all([
      db.segmentMember.findMany({ where, orderBy: { userId: 'asc' }, ...paging(req.query) }),
      db.segmentMember.count({ where }),
      db.segmentMember.findMany({
        where,
        select: { scores: true, cluster: true },
        take: 5000,
        orderBy: { userId: 'asc' },
      }),
      db.$queryRaw`SELECT p.name,count(*)::int n FROM "Favorite" f JOIN "SegmentMember" m USING("userId") JOIN "Product" p ON p.id=f."productId"
    WHERE m."runId"=${run.id} AND (${group}='' OR segment=${group}) GROUP BY p.name ORDER BY n DESC LIMIT 5`,
      db.$queryRaw`SELECT coalesce(i."categoryName",c.name) name,sum(i.quantity)::int n FROM "Order" o JOIN "SegmentMember" m USING("userId")
    JOIN "OrderItem" i ON i."orderId"=o.id JOIN "Product" p ON p.id=i."productId" JOIN "Category" c ON c.id=p."categoryId"
    WHERE m."runId"=${run.id} AND (${group}='' OR segment=${group}) AND o.status='completed' AND o.payment='paid'
    AND o."createdAt">=${new Date(run.config.gte)} AND o."createdAt"<${new Date(run.config.end)}
    GROUP BY 1 ORDER BY n DESC LIMIT 5`,
    ]);
    const users = await db.user.findMany({
      where: { id: { in: members.map((v) => v.userId) } },
      select: { id: true, name: true },
    });
    res.json({
      ...run.result,
      simulation: Boolean(await db.researchRun.count({ where: { kind: 'simulation' } })),
      total,
      points,
      interests,
      genres,
      updated: run.createdAt,
      config: run.config,
      rows: members.map((m) => ({
        ...m,
        name: users.find((u) => u.id === m.userId)?.name,
        group: names[m.segment],
      })),
    });
  });
}
