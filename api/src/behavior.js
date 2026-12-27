import { db, cache } from '../prisma/store.js';
import { period, version, versionKey } from './operations.js';
import { fail } from './security.js';

const pct = (a, b) => (b ? Math.round((a * 10000) / b) / 100 : null);
const day = 86400000;
async function analyze(start, end, q, details) {
  const [summary] = await db.$queryRaw`
  WITH raw AS MATERIALIZED (
    SELECT e.*, coalesce('u:'||e."userId",e."anonymousId",e."sessionId") person,
      coalesce(e."categoryId",p."categoryId") category,p.name,
      CASE WHEN o.status='completed' AND o.payment='paid' THEN o.total-o."shippingFee"+o."shippingDiscount" END net
    FROM "Event" e LEFT JOIN "Product" p ON e."productId"=p.id
    LEFT JOIN "Order" o ON e."orderId"=o.id LEFT JOIN "User" u ON u.id=e."userId"
    WHERE e.at>=${start} AND e.at<${end} AND (u.role IS NULL OR u.role='customer')
      AND (e.type<>'purchase' OR o.status NOT IN ('cancelled','returned'))
  ), ev AS MATERIALIZED (
    SELECT * FROM raw WHERE "sessionId" IN (
      SELECT "sessionId" FROM raw r LEFT JOIN "SegmentMember" m ON r."userId"=m."userId"
      WHERE (${q.segment}='' OR segment=${q.segment})
      GROUP BY "sessionId" HAVING (${q.device}='' OR bool_or(device=${q.device}))
        AND bool_or((${q.book}='' OR r."productId"=${q.book}) AND (${q.category}='' OR category=${q.category}))
    )
  ), s AS (
    SELECT "sessionId" sid,min(at) first_at,max(at) last_at,min(at) FILTER(WHERE type='view_product') v,
      min(at) FILTER(WHERE type='add_to_cart') a,min(at) FILTER(WHERE type='checkout') c,
      max(at) FILTER(WHERE type='purchase') b FROM ev GROUP BY 1
  ), carts AS (SELECT sid,min(at) cart FROM s JOIN ev ON sid="sessionId" WHERE type='add_to_cart' AND at>v GROUP BY 1),
  checks AS (SELECT sid,min(at) pay FROM carts JOIN ev ON sid="sessionId" WHERE type='checkout' AND at>cart GROUP BY 1),
  people AS (
    SELECT person,min("userId") uid,min("anonymousId") anon,count(net) orders FROM ev GROUP BY 1
  ), prior AS (
    SELECT DISTINCT coalesce('u:'||"userId","anonymousId","sessionId") person FROM "Event" WHERE at<${start}
  ), grid AS (
    SELECT extract(isodow FROM at AT TIME ZONE 'Asia/Ho_Chi_Minh') d,extract(hour FROM at AT TIME ZONE 'Asia/Ho_Chi_Minh') h,count(*) n
    FROM ev WHERE type<>'session_start' GROUP BY 1,2
  ), removed AS (
    SELECT "sessionId","productId",max(at) at FROM ev WHERE type='remove_cart' GROUP BY 1,2
  ), bought AS (SELECT "sessionId",i."productId",max(at) at FROM ev JOIN "OrderItem" i USING("orderId") GROUP BY 1,2),
  products AS (
    SELECT "productId" id,name,count(*) FILTER(WHERE type='view_product') views,count(*) FILTER(WHERE type='favorite') favorites,count(*) FILTER(WHERE type='add_to_cart') adds,
      count(DISTINCT "sessionId") FILTER(WHERE type='add_to_cart' AND (b.at IS NULL OR b.at<=x.at)
        AND (removed.at IS NULL OR removed.at<=x.at)) abandoned
    FROM ev x LEFT JOIN bought b USING("sessionId","productId")
    LEFT JOIN removed USING("sessionId","productId") WHERE "productId" IS NOT NULL GROUP BY 1,2
  ), sold AS (SELECT i."productId" id,count(*) buys FROM ev JOIN "OrderItem" i USING("orderId") GROUP BY 1),
  catalog AS (SELECT products.*,coalesce(buys,0) buys FROM products LEFT JOIN sold USING(id)),
  keywords AS (SELECT keyword,count(*) n,count(*) FILTER(WHERE results=0) empty FROM ev WHERE type='search' GROUP BY 1),
  cohorts AS (
    SELECT person,date_trunc('month',min(at) AT TIME ZONE 'Asia/Ho_Chi_Minh') origin
    FROM (SELECT coalesce('u:'||"userId","anonymousId","sessionId") person,at FROM "Event" WHERE at<${end}) x
    JOIN people USING(person) GROUP BY 1
  ), retention AS (
    SELECT to_char(origin,'MM/YYYY') cohort,to_char(at AT TIME ZONE 'Asia/Ho_Chi_Minh','MM/YYYY') AS "month",
      count(DISTINCT person) n FROM cohorts JOIN ev USING(person)
    WHERE origin>=date_trunc('month',${start}::timestamptz AT TIME ZONE 'Asia/Ho_Chi_Minh') GROUP BY 1,2
  )
  SELECT json_build_object('sessions',count(*),'viewed',count(v),'added',count(cart),'checked',count(pay),
    'ordered',count(*) FILTER(WHERE b>pay),'buyers',count(b),'duration',round(avg(extract(epoch FROM last_at-first_at))),
    'carts',count(a),'cartLost',count(*) FILTER(WHERE a IS NOT NULL AND (b IS NULL OR b<=a)),
    'checks',count(c),'checkoutLost',count(*) FILTER(WHERE c IS NOT NULL AND (b IS NULL OR b<=c))) AS steps,
    (SELECT json_build_object('active',count(*),'returning',count(prior.person),'repeat',count(*) FILTER(WHERE orders>1),
      'purchasers',count(*) FILTER(WHERE orders>0)) FROM people LEFT JOIN prior USING(person)) audience,
    (SELECT json_build_object('views',count(*) FILTER(WHERE type='visit'),'orders',count(net),'revenue',coalesce(sum(net),0),
      'impressions',count(*) FILTER(WHERE type='impression'),'clicked',count(DISTINCT "impressionId") FILTER(WHERE "impressionId" IN (SELECT id FROM ev WHERE type='impression')),
      'searchClicks',count(*) FILTER(WHERE type='search_click')) FROM ev) totals,
    (SELECT json_agg(grid) FROM grid) grid,
    (SELECT json_agg(x) FROM (SELECT * FROM catalog WHERE views>0 ORDER BY views DESC,buys LIMIT 20)x) products,
    (SELECT json_agg(x) FROM (
      SELECT * FROM catalog WHERE views>0
        AND views >= (SELECT percentile_disc(0.75) WITHIN GROUP(ORDER BY views) FROM catalog WHERE views>0)
        AND buys::numeric/nullif(views,0) < (SELECT sum(buys)/nullif(sum(views),0) FROM catalog WHERE views>0)
      ORDER BY buys::numeric/views, views DESC,id LIMIT 10)x) underperforming,
    (SELECT json_agg(x) FROM (SELECT * FROM catalog WHERE abandoned>0 ORDER BY abandoned DESC LIMIT 20)x) abandoned,
    (SELECT json_agg(x) FROM (SELECT * FROM keywords ORDER BY n DESC LIMIT 20)x) keywords,
    (SELECT json_agg(x) FROM (SELECT * FROM keywords WHERE empty>0 ORDER BY empty DESC LIMIT 20)x) empty,
    (SELECT json_agg(x) FROM (SELECT * FROM catalog WHERE favorites>0 ORDER BY favorites DESC LIMIT 10)x) favorites,
    (SELECT json_agg(x) FROM (SELECT * FROM catalog WHERE adds>0 ORDER BY adds DESC LIMIT 10)x) adds,
    (SELECT json_agg(x) FROM (SELECT c.name,count(*) n FROM ev JOIN "Category" c ON c.id=ev.category WHERE type='view_product' GROUP BY c.name ORDER BY n DESC LIMIT 10)x) categories,
    (SELECT json_agg(retention ORDER BY to_date(cohort,'MM/YYYY'),to_date("month",'MM/YYYY')) FROM retention) retention
    FROM s LEFT JOIN carts USING(sid) LEFT JOIN checks USING(sid)`;
  const { steps: s, audience: a, totals: t } = summary;
  const metrics = {
    views: t.views,
    sessions: s.sessions,
    active: a.active,
    fresh: a.active - a.returning,
    returning: a.returning,
    seconds: s.duration,
    conversion: pct(s.buyers, s.sessions),
    cart: pct(s.cartLost, s.carts),
    checkout: pct(s.checkoutLost, s.checks),
    average: t.orders ? Math.round(t.revenue / t.orders) : null,
    rpv: a.active ? Math.round(t.revenue / a.active) : null,
    ctr: pct(t.clicked, t.impressions),
    repeat: pct(a.repeat, a.purchasers),
  };
  return details
    ? { ...summary, metrics, funnel: [s.sessions, s.viewed, s.added, s.checked, s.ordered] }
    : metrics;
}
export async function behaviorReport(req, res) {
  const { gte, lt } = period(req.query),
    span = lt - gte;
  if (span > 366 * day) fail(400, 'Chọn tối đa 366 ngày.');
  const q = Object.fromEntries(
    ['device', 'segment', 'category', 'book'].map((k) => [k, String(req.query[k] || '').slice(0, 120)]),
  );
  const revision = await version(),
    key = versionKey() + ':behavior:v2:' + JSON.stringify([revision, gte, lt, q]);
  if (revision) {
    const hit = await cache.get(key).catch(() => null);
    if (hit) return res.json(JSON.parse(hit));
  }
  const data = await analyze(gte, lt, q, true);
  data.simulation = Boolean(await db.researchRun.count({ where: { kind: 'simulation' } }));
  data.previous = await analyze(new Date(+gte - span), gte, q, false);
  if (revision) await cache.set(key, JSON.stringify(data), { EX: 60 }).catch(() => {});
  res.json(data);
}
