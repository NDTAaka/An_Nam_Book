import { segment } from '../api/src/segments.js';
import { db } from '../api/prisma/store.js';
import assert from 'node:assert/strict';
assert(/^\/ans_sim_\d+$/.test(new URL(process.env.DATABASE_URL).pathname));
try {
  const r = await segment({ from: '2025-12-17', to: '2026-12-16' });
  console.log(
    JSON.stringify({
      count: r.count,
      clusters: r.clusters.length,
      curve: r.curve,
      groups: r.groups.map((g) => [g.id, g.count]),
    }),
  );
  assert.equal(r.count, await db.segmentMember.count());
} finally {
  await db.$disconnect();
}
