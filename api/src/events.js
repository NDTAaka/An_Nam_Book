import { randomUUID } from 'node:crypto';
import { db } from '../prisma/store.js';
import { digest, fail } from './security.js';
const idle = 30 * 60000;
export function nextSession(previous, now, newId = randomUUID) {
  return !previous || now - previous.lastSeen >= idle ? newId() : previous.sessionId;
}
export async function touch(tx, visitorId) {
  const now = new Date();
  const initial = randomUUID();
  await tx
    .$executeRaw`INSERT INTO "Visitor" ("id","sessionId","lastSeen") VALUES (${visitorId},${initial},${now}) ON CONFLICT ("id") DO NOTHING`;
  const [v] = await tx.$queryRaw`SELECT * FROM "Visitor" WHERE "id"=${visitorId} FOR UPDATE`;
  const sessionId = nextSession(v, now);
  await tx.visitor.update({ where: { id: visitorId }, data: { lastSeen: new Date(Math.max(+now, +v.lastSeen)), sessionId } });
  return sessionId;
}
export function searchKeyword(input) {
  if (typeof input !== 'string' || input.length > 180) return null;
  const term = input.normalize('NFKC').trim().toLowerCase().replace(/\s+/gu, ' ');
  if (!/^[\p{L}\p{M}0-9 .'-]{1,80}$/u.test(term)) return null;
  if (/(?:\d[ .-]*){6}|[a-z0-9]{24,}|(?:^| )(?:otp|token|password|mật khẩu|cccd|sđt)(?: |$)/u.test(term)) return null;
  return term;
}

export const subject = req => digest(req.user ? 'u:' + req.user.id : 'v:' + req.visitor);
export const historyLimit = 20;
export const viewOwner = req => req.user
  ? { userId: req.user.id }
  : { userId: null, anonymousId: subject(req) };
export async function lifecycle(tx, order, type, key) {
  const original = await tx.event.findUnique({where:{orderId:order.id}});
  if (!original || !original.userId || !(await tx.user.findUnique({where:{id:original.userId}}))?.analytics) return;
  await tx.event.createMany({data:[{id:digest(type+':'+key),userId:order.userId,sessionId:original.sessionId,
    type,linkedOrderId:order.id,source:'server'}],skipDuplicates:true});
}
export async function pruneEvents() {
  const days = Number(process.env.ANALYTICS_RETENTION_DAYS || 400);
  if(!Number.isInteger(days)||days<1) return;
  const lt=new Date(Date.now()-days*86400000);
  await db.$transaction(async tx=>{
    await tx.event.deleteMany({where:{type:'click', OR:[{at:{lt}},{impression:{at:{lt}}}]}});
    await tx.event.deleteMany({where:{at:{lt}}});
    await tx.cartRequest.deleteMany({where:{at:{lt:new Date(Date.now()-7*86400000)}}});
    await tx.visitor.deleteMany({where:{lastSeen:{lt}}});
    await tx.suggestion.deleteMany({where:{at:{lt:new Date(Date.now()-86400000)}}});
  },{timeout:60000});
}
export async function record(tx, req, data) {
  if(req.noTrack)return false;
  const userId = req.user?.id ?? null;
  if (userId) await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id"=${userId} FOR UPDATE`;
  const sessionId = await touch(tx, req.visitor);
  const anonymousId = userId ? null : subject(req);
  await tx.event.createMany({data:[{id:'start-'+sessionId,type:'session_start',sessionId,userId,anonymousId}],skipDuplicates:true});
  const existing = await tx.event.findUnique({ where: { id: data.id } });
  if (existing) {
    if (existing.type !== data.type || existing.userId !== userId || existing.productId !== (data.productId ?? null) || existing
      .impressionId !== (data.impressionId ?? null)) fail(409, 'Mã sự kiện đã được sử dụng.');
    return false;
  }
  // touch() holds the visitor lock until commit, including concurrent retries.
  if (data.type === 'search' && await tx.event.findFirst({
    where: { sessionId, type: 'search', keyword: data.keyword, at: { gte: new Date(Date.now() - 10000) } },
    select: { id: true }
  })) return false;
  if (data.type === 'click') {
    const impression = await tx.event.findUnique({ where: { id: data.impressionId } });
    if (!impression || impression.type !== 'impression' || impression.sessionId !== sessionId || impression.userId !== userId ||
      impression.productId !== data.productId) fail(400, 'Thẻ gợi ý không thuộc phiên này.');
    data.position = impression.position;
    for(const k of ['version','experimentId','variant','recommendationId','source'])data[k]=impression[k];
  }
  if(data.type==='impression' && data.recommendationId){
    const batch=await tx.suggestion.findUnique({where:{id:data.recommendationId}});
    if(!batch || batch.subject!==subject(req) || batch.items[data.position-1]!==data.productId)fail(400,'Gợi ý không hợp lệ.');
    for(const k of ['version','experimentId','variant','source'])data[k]=batch[k];
  }
  const at=new Date();
  if(req.lastEventTime && +at<=req.lastEventTime)at.setTime(req.lastEventTime+1);
  req.lastEventTime=+at;
  await tx.event.create({ data: { ...data, userId, sessionId,anonymousId,at,source:data.source||'server' } });
  if (anonymousId && data.type === 'view_product') {
    // Keep aggregate counts, but unlink older titles from this guest's history.
    await tx.$executeRaw`
      UPDATE "Event" SET "anonymousId" = NULL
      WHERE "userId" IS NULL AND "anonymousId" = ${anonymousId} AND type = 'view_product'
        AND "productId" IN (
          SELECT "productId" FROM "Event"
          WHERE "userId" IS NULL AND "anonymousId" = ${anonymousId} AND type = 'view_product'
          GROUP BY "productId" ORDER BY max(at) DESC, "productId" OFFSET ${historyLimit}
        )`;
  }
  if (userId && ['view_product', 'add_to_cart', 'purchase', 'click','favorite','remove_favorite','rate_product','remove_cart','update_cart_quantity'].includes(data.type)) await tx.user.update({ where: { id: userId },
    data: { revision: { increment: 1 } } });
  return true;
}
