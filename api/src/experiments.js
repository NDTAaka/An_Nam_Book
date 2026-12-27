import { db } from '../prisma/store.js';
import { audit, oneOf } from './operations.js';
import { fail, string, number } from './security.js';

export function installExperiments(api) {
  api.post('/admin/experiments', async (req, res) => {
    const b = req.body,
      start = new Date(Math.max(Date.now(), Date.parse(b.start))),
      end = new Date(b.end);
    if (!(start < end)) fail(400, 'Thời gian thử nghiệm không hợp lệ.');
    const data = {
      start,
      end,
      name: string(b.name, 'tên thử nghiệm', 100),
      allocation: number(b.allocation, 1, 99, 'tỷ lệ nhóm A'),
      metric: oneOf(b.metric, ['ctr', 'conversion', 'cart', 'rpu']),
      baseline: oneOf(b.baseline, ['popular', 'content']),
    };
    const row = await db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(73172)`;
      if (await tx.experiment.count({ where: { stopped: false, start: { lt: end }, end: { gt: start } } }))
        fail(409, 'Đang có thử nghiệm khác trong khoảng này.');
      const result = await tx.experiment.create({ data });
      await audit(tx, req.user, 'Tạo thử nghiệm', result.id);
      return result;
    });
    res.json(row);
  });
  api.post('/admin/experiments/:id/stop', async (req, res) => {
    const row = await db.experiment.findUniqueOrThrow({ where: { id: req.params.id } });
    await db.experiment.update({
      where: { id: row.id },
      data: { stopped: true, end: new Date(Math.min(Date.now(), +row.end)) },
    });
    await audit(db, req.user, 'Dừng thử nghiệm', row.id);
    res.json({ ok: true });
  });
  api.get('/admin/experiments', async (_req, res) => {
    const [runs, scores] = await Promise.all([
      db.experiment.findMany({ orderBy: { start: 'desc' }, take: 25 }),
      db.$queryRaw`
    WITH cards AS (
      SELECT e.id,e."sessionId" sid,e."productId" book,e."experimentId" experiment,e.variant,
       coalesce(e."userId",e."anonymousId") person,min(c.at) clicked,count(c.id)::int clicks
      FROM "Event" e JOIN "Experiment" t ON t.id=e."experimentId"
      LEFT JOIN "Event" c ON c."impressionId"=e.id AND c.at<t.end
      WHERE e.type='impression' AND (NOT EXISTS(SELECT 1 FROM "Product" WHERE source<>'DEMO')
        OR EXISTS(SELECT 1 FROM "Product" p WHERE p.id=e."productId" AND p.source<>'DEMO'))
        AND e.at>=t.start AND e.at<t.end GROUP BY e.id
    ), sales AS (
      SELECT DISTINCT ON (o.id) o.id,k.experiment,k.variant,k.person,o.total-o."shippingFee"+o."shippingDiscount" net
      FROM cards k JOIN "Event" e ON e."sessionId"=k.sid AND e.type='purchase'
      JOIN "Order" o ON o.id=e."orderId" JOIN "OrderItem" l ON l."orderId"=o.id AND l."productId"=k.book
      WHERE o.status='completed' AND o.payment='paid' AND e.at>k.clicked AND e.at<=k.clicked+interval '24 hours'
      ORDER BY o.id,k.clicked DESC,k.id
    ), sums AS (
      SELECT experiment,variant,count(DISTINCT person)::int buyers,sum(net)::float8 revenue FROM sales GROUP BY 1,2
    ), groups AS (
      SELECT experiment,variant,count(*)::int impressions,sum(clicks)::int clicks,count(clicked)::int clicked,
      count(DISTINCT person)::int users,count(DISTINCT person) FILTER(WHERE EXISTS(
        SELECT 1 FROM "Event" a WHERE a.type='add_to_cart' AND a."productId"=k.book AND a."sessionId"=k.sid
        AND a.at>k.clicked AND a.at<=k.clicked+interval '24 hours'))::int carts
      FROM cards k GROUP BY 1,2
    ) SELECT * FROM groups LEFT JOIN sums USING(experiment,variant)`,
    ]);
    res.json(runs.map((r) => ({ ...r, groups: scores.filter((v) => v.experiment === r.id) })));
  });
}
