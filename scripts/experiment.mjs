import assert from 'node:assert/strict';
import { db } from '../api/prisma/store.js';
import { queue, execute, summary } from '../api/src/research.js';
import { behaviorReport } from '../api/src/behavior.js';
assert(/^\/ans_sim_\d+$/.test(new URL(process.env.DATABASE_URL).pathname));
try {
  const query = { from: '2026-09-01', to: '2026-12-16' };
  for (const kind of ['train', 'evaluate']) {
    const run = await queue(kind, query);
    await execute(run);
    const { result, status, error } = await db.researchRun.findUnique({
      where: { id: run.id },
      select: summary,
    });
    assert.equal(status, 'done', error || kind);
    if (kind === 'train') console.log(result);
    else {
      console.log('validation', result.validation, 'chosen', result.blend);
      for (const r of result.test)
        console.log(
          r.group,
          r.method,
          r.users,
          ...[
            'precision5',
            'recall5',
            'ndcg5',
            'precision10',
            'recall10',
            'ndcg10',
            'hit10',
            'map10',
            'coverage',
            'diversity',
            'ms',
          ].map((k) => r[k].toFixed(4)),
        );
    }
  }
  const start = Date.now();
  await behaviorReport(
    { query },
    { json: (d) => console.log('Analytics', d.funnel, 'ms', Date.now() - start) },
  );
} finally {
  await db.$disconnect();
}
