export { Prisma } from '@prisma/client';
import { PrismaClient } from '@prisma/client';
import { createClient } from 'redis';
export const db = new PrismaClient();
export const cache = process.env.REDIS_URL ? createClient({
  url: process.env.REDIS_URL,
  disableOfflineQueue: true,
  socket: { connectTimeout: 600, reconnectStrategy: retries => Math.min(5000, 300 * (1 + retries)) },
}) : null;
cache?.on('error', () => {});
export function connectCache() { cache?.connect().catch(() => {}); }
