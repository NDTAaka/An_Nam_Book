import { gzipSync, gunzipSync } from 'node:zlib';
import { db } from '../prisma/store.js';
import { digest, fail } from './security.js';
import { audit, invalidate, oneOf, period } from './operations.js';

const day = 86400000;
const configWeights = { view_product: 1, favorite: 3, add_to_cart: 4, purchase: 5 };
export const summary = {
  id: true,
  kind: true,
  createdAt: true,
  finishedAt: true,
  config: true,
  result: true,
  active: true,
  status: true,
  error: true,
};

export async function ai(path, data, timeout = 15000) {
  const response = await fetch(new URL('/internal/' + path, process.env.AI_URL || 'http://127.0.0.1:8000'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(timeout),
  });
  if (!response.ok)
    fail(
      response.status,
      response.status === 422 ? 'Chưa đủ dữ liệu huấn luyện.' : 'Dịch vụ AI chưa sẵn sàng.',
    );
  return response.json();
}

export async function snapshot(cutoff, weights = configWeights, live = false) {
  const realCatalog=await db.product.findFirst({where:{source:{not:'DEMO'},...(live?{visible:true}:{})},select:{id:true}});
  const [books, rows] = await db.$transaction(
    [
      db.product.findMany({
        where: { visible: true, deletedAt: null, ...(realCatalog?{source:{not:'DEMO'}}:{}) },
        include: { category: true, publisher: true },
        orderBy: { id: 'asc' },
      }),
      db.$queryRaw`
  SELECT coalesce(e."userId",e."anonymousId",e."sessionId") person,e."productId" book,e.type,e.at,
    coalesce((metadata->>'stars')::int,1) qty, e."userId" IS NOT NULL AS registered
  FROM "Event" e LEFT JOIN "User" u ON u.id=e."userId"
  WHERE e.at<${new Date(cutoff)} AND e.type IN ('view_product','favorite','remove_favorite','add_to_cart','remove_cart','rate_product')
    AND e."productId" IS NOT NULL AND (u.id IS NULL OR (u.role='customer' AND u.analytics))
  UNION ALL
  SELECT o."userId",i."productId",'purchase',coalesce(h.completed,o."createdAt"),i.quantity,true
  FROM "Order" o JOIN "OrderItem" i ON i."orderId"=o.id JOIN "User" u ON u.id=o."userId"
  LEFT JOIN (SELECT "orderId",min(at) completed FROM "History" WHERE status='completed' GROUP BY 1) h ON h."orderId"=o.id
  WHERE u.role='customer' AND u.analytics AND o.status='completed' AND o.payment='paid'
    AND coalesce(h.completed,o."createdAt")<${new Date(cutoff)} ORDER BY 4,1,2,3`,
    ],
    { isolationLevel: 'RepeatableRead' },
  );
  const products = books.map((p) => ({
    id: p.id,
    name: p.name,
    price: p.price,
    visible: p.visible,
    stock: p.stock,
    author: p.author,
    category: p.category.name,
    description: p.description,
    keywords: p.details?.keywords,
    publisher: p.publisher?.name,
    topic: p.details?.summary,
    created: +p.createdAt || 0,
  }));
  const people = new Map();
  const eligible=new Set(products.map(p=>p.id));
  const events = rows.filter(e=>eligible.has(e.book)).map((e) => {
    const k = (e.registered ? 'u:' : 'v:') + e.person;
    if (!people.has(k)) people.set(k, e.registered ? digest(k) : e.person);
    return [people.get(k), e.book, e.type, +e.at, e.qty];
  });
  return { products, events, cutoff, weights };
}
export async function restore(id) {
  const row = await db.researchRun.findUniqueOrThrow({ where: { id }, select: { artifact: true } });
  return ai('build', JSON.parse(gunzipSync(row.artifact)), 60000);
}
export async function execute(run) {
  const { id, kind, config } = run;
  if (
    !(await db.researchRun.updateMany({ where: { id, status: 'queued' }, data: { status: 'running' } })).count
  )
    return;
  try {
    const payload = await snapshot(Math.min(Date.now(), config.end), config.weights);
    payload.id = id;
    let result, artifact;
    if (kind === 'train') {
      // Store the input snapshot only after the Python service validated the sparse model.
      result = await ai('build', payload, 60000);
      if (result.products < 1 || !result.features || !result.interactions) throw Error();
      artifact = gzipSync(JSON.stringify(payload));
    } else {
      result = await ai('benchmark', { ...payload, bounds: config.bounds, seed: config.seed }, 240000);
      if (!Array.isArray(result.test)) throw Error();
    }
    result.durationMs = Date.now() - Number(run.createdAt);
    await db.researchRun.update({
      where: { id },
      data: { status: 'done', finishedAt: new Date(), result, artifact },
    });
  } catch (e) {
    await db.researchRun.update({
      where: { id },
      data: {
        status: 'failed',
        finishedAt: new Date(),
        error:
          e.status === 422
            ? 'Thiếu dữ liệu hợp lệ'
            : 'Không thể hoàn thành tác vụ AI. Kiểm tra dịch vụ và dữ liệu.',
      },
    });
  }
}
export async function queue(kind, body = {}) {
  const end = Date.now(),
    config = { end, seed: 1701, blend: body.blend || [0.4, 0.4, 0.2], weights: { ...configWeights } };
  if (
    !Array.isArray(config.blend) ||
    config.blend.length !== 3 ||
    !config.blend.every((v) => Number.isFinite(v) && v >= 0 && v <= 1) ||
    Math.abs(config.blend.reduce((s, v) => s + v, 0) - 1) > 0.00001
  )
    fail(400, 'Tổng ba trọng số phải bằng 1.');
  for (const k of Object.keys(configWeights)) {
    const v = body.weights?.[k] ?? configWeights[k];
    if (!Number.isFinite(v) || v <= 0 || v > 20) fail(400, 'Trọng số hành vi chưa hợp lệ.');
    config.weights[k] = v;
  }
  if (kind === 'evaluate') {
    const { gte, lt } = period(body);
    config.end = Math.min(+lt, end);
    const span = config.end - gte;
    if (span < 2 * day) fail(400, 'Chọn ít nhất hai ngày đã qua cho tập xác thực và kiểm thử.');
    config.bounds = [+gte, +gte + Math.floor(span / 2), config.end];
  }
  return db.researchRun.create({ data: { kind, config, status: 'queued' } });
}
export async function tick() {
  await db.researchRun.updateMany({
    where: { status: 'running', createdAt: { lt: new Date(Date.now() - 600000) } },
    data: { status: 'failed', error: 'Tác vụ bị gián đoạn hoặc quá hạn' },
  });
  const queued = await db.researchRun.findFirst({
    where: { status: 'queued' },
    orderBy: { createdAt: 'asc' },
  });
  if (queued) return execute(queued);
  const interval = Number(process.env.TRAIN_INTERVAL_HOURS || 0);
  if (
    interval >= 1 &&
    !(await db.researchRun.count({
      where: { kind: 'train', createdAt: { gt: new Date(Date.now() - interval * 3600000) } },
    }))
  )
    await queue('train');
}
export function installResearch(api) {
  api.get('/admin/ai-evaluation', async (req, res) => {
    const runs = await db.researchRun.findMany({
      where: { kind: { in: ['train', 'evaluate', 'outage'] } },
      orderBy: { createdAt: 'desc' },
      take: 35,
      select: summary,
    });
    const active = await db.researchRun.findFirst({
      where: { kind: 'train', active: true },
      select: summary,
    });
    const service = await fetch(new URL('/health', process.env.AI_URL || 'http://127.0.0.1:8000'), {
      signal: AbortSignal.timeout(1500),
    })
      .then((r) => r.ok)
      .catch(() => false);
    res.json({
      runs,
      active,
      service,
      simulation: await db.researchRun.findFirst({ where: { kind: 'simulation' }, select: { config: true } }),
    });
  });
  api.post('/admin/ai-evaluation', async (req, res) => {
    const run = await queue(oneOf(req.body.kind, ['train', 'evaluate']), req.body);
    await audit(db, req.user, 'Tạo tác vụ AI', run.id);
    res.status(202).json({ id: run.id });
    setImmediate(() => execute(run).catch(() => console.error('Lỗi tác vụ AI')));
  });
  api.post('/admin/ai-evaluation/:id/activate', async (req, res) => {
    const id = req.params.id;
    const run = await db.researchRun.findFirstOrThrow({
      where: { id, kind: 'train', status: 'done' },
      select: summary,
    });
    const check = await restore(id);
    if (!check.features || check.algorithm !== run.result.algorithm || check.products !== run.result.products)
      fail(409, 'Mô hình không còn tương thích.');
    await db.$transaction(async (tx) => {
      await tx.researchRun.updateMany({ where: { kind: 'train', active: true }, data: { active: false } });
      await tx.researchRun.update({ where: { id }, data: { active: true } });
      await audit(tx, req.user, 'Kích hoạt mô hình', id);
    });
    await invalidate(true);
    res.json({ ok: true });
  });
}
