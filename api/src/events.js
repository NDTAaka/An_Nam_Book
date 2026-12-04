import { randomUUID } from 'node:crypto';
import { fail } from './security.js';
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
export async function record(tx, req, data) {
  const userId = req.user?.id ?? null;
  if (userId) await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id"=${userId} FOR UPDATE`;
  const sessionId = await touch(tx, req.visitor);
  const existing = await tx.event.findUnique({ where: { id: data.id } });
  if (existing) {
    if (existing.type !== data.type || existing.userId !== userId || existing.productId !== (data.productId ?? null) || existing
      .impressionId !== (data.impressionId ?? null)) fail(409, 'Mã sự kiện đã được sử dụng.');
    return false;
  }
  if (data.type === 'click') {
    const impression = await tx.event.findUnique({ where: { id: data.impressionId } });
    if (!impression || impression.type !== 'impression' || impression.sessionId !== sessionId || impression.userId !== userId ||
      impression.productId !== data.productId) fail(400, 'Thẻ gợi ý không thuộc phiên này.');
    data.position = impression.position;
    data.version = impression.version;
  }
  await tx.event.create({ data: { ...data, userId, sessionId } });
  if (userId && ['view_product', 'add_to_cart', 'purchase', 'click'].includes(data.type)) await tx.user.update({ where: { id: userId },
    data: { revision: { increment: 1 } } });
  return true;
}
