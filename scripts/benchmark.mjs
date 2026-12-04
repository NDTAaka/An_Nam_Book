import { cpus, totalmem, platform, release, arch } from 'node:os';
import { readFile, writeFile } from 'node:fs/promises';
import { db, cache } from '../api/prisma/store.js';
import { cacheKey } from '../api/src/recommend.js';
import { client } from './http-client.mjs';

if (process.env.ISOLATED_BENCHMARK !== '1') throw Error('Chỉ đo tải trên project Compose thử riêng.');
if (!cache) throw Error('Cần Redis để phân biệt cache nóng và lạnh.');
const durationMs = 300000;
const users = await db.user.findMany({ where: { id: { in: [0, 1, 3, 4, 5, 6, 7, 8, 9, 10].map(i => 'reader-' + i) } },
  orderBy: { id: 'asc' } });
if (users.length !== 10) throw Error('Cần seed --full trước khi đo.');
try {
  await cache.connect();
  const clients = await Promise.all(users.map(async user => {
    const call = client('http://127.0.0.1:3001/api');
    const login = await call('/login', 'POST', { email: user.email, password: process.env.DEMO_PASSWORD });
    if (login.status !== 200) throw Error('Đăng nhập đo tải thất bại.');
    return call;
  }));
  const report = { utc: new Date().toISOString(), platform: platform() + ' ' + release() + ' ' + arch(), cpu: cpus()[0]?.model,
    logicalCpus: cpus().length, memoryBytes: totalmem(), node: process.version, concurrency: 10, durationPerModeMs: durationMs,
    modes: [] };
  for (const key of ['cpu.max', 'memory.max']) report[key] = await readFile('/sys/fs/cgroup/' + key, 'utf8').then(x => x.trim())
    .catch(() => null);
  for (const mode of ['hot', 'cold']) {
    await Promise.all(clients.map(async (call, i) => {
      await cache.del(cacheKey(users[i]));
      const first = await call('/recommendations');
      const second = await call('/recommendations');
      if (first.status !== 200 || first.data.version === 'popular-v1' || second.data.cached !== true) throw Error(
        'AI hoặc Redis chưa sẵn sàng để đo.');
    }));
    const times = [];
    let errors = 0;
    const end = performance.now() + durationMs;
    await Promise.all(clients.map(async (call, i) => {
      while (performance.now() < end) {
        if (mode === 'cold') await cache.del(cacheKey(users[i]));
        const start = performance.now();
        try {
          const r = await call('/recommendations');
          if (r.status !== 200 || r.data.cached !== (mode === 'hot') || r.data.version === 'popular-v1') errors++;
        } catch { errors++; }
        times.push(performance.now() - start);
      }
    }));
    times.sort((a, b) => a - b);
    report.modes.push({ mode, requests: times.length, errors, errorRate: errors / times.length, p95Ms: times[Math.ceil(times
        .length * .95) - 1], targetHotMs: 500 });
  }
  await writeFile(new URL('../reports/benchmark.json', import.meta.url), JSON.stringify(report, null, 2) + '\n');
  console.log(report);
} finally { if (cache.isOpen) await cache.disconnect();
  await db.$disconnect(); }
