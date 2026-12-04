import { app } from './app.js';
import { connectCache, db, cache } from '../prisma/store.js';
connectCache();
const port = Number(process.env.API_PORT || 3001);
const server = app.listen(port, process.env.API_HOST || '127.0.0.1', error => {
  if (error) throw error;
  console.log('API chạy ở cổng', port);
});
process.once('SIGTERM', () => server.close(async () => {
  if (cache?.isOpen) await cache.disconnect();
  await db.$disconnect();
}));
