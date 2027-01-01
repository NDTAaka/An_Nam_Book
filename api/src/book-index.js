import { db } from '../prisma/store.js';
import { ai } from './research.js';
import { versionKey } from './operations.js';
import { digest } from './security.js';

const builds = new Map();
export const realBooks = { source: { not: 'DEMO' }, deletedAt: null };
async function indexKey(publicOnly) {
  const summary = await db.product.aggregate({
    where: { ...realBooks, ...(publicOnly ? { visible: true } : {}) },
    _count: true,
    _max: { updatedAt: true },
  });
  return summary._count ? digest(JSON.stringify([versionKey(), publicOnly, summary])) : null;
}
export async function rebuild(publicOnly = false, key) {
  key ??= await indexKey(publicOnly);
  if (!key) return null;
  if (!builds.has(key)) {
    const task = async () => {
      const books = await db.product.findMany({
        where: { ...realBooks, ...(publicOnly ? { visible: true } : {}) },
        orderBy: { id: 'asc' },
        select: { id: true, name: true, description: true, author: true, category: {select:{name:true}}, price:true, visible:true, stock:true },
      });
      return ai('catalog', { key, books: books.map(b=>({...b,category:b.category.name})) }, 45000);
    };
    builds.set(
      key,
      task().finally(() => builds.delete(key)),
    );
  }
  return builds.get(key);
}
export async function neighbors(input, publicOnly = true) {
  const key = await indexKey(publicOnly);
  if (!key) return [];
  const lookup = () => ai('neighbors', { key, ...input }, 2500);
  try {
    return await lookup();
  } catch (e) {
    if (e.status !== 404) throw e;
    await rebuild(publicOnly, key);
    return lookup();
  }
}
