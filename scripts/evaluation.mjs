import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { fixture } from '../api/prisma/fixture.js';
const model = JSON.parse(await readFile(new URL('../ai/model.json', import.meta.url)));
const day = 86400000;
export function metrics(ranked, targets) {
  const hits = ranked.slice(0, 5).map(id => Number(targets.has(id)));
  const dcg = hits.reduce((s, h, i) => s + h / Math.log2(i + 2), 0);
  const ideal = Array.from({ length: Math.min(5, targets.size) }, (_, i) => 1 / Math.log2(i + 2)).reduce((s, n) => s + n, 0);
  return { hr: Number(hits.some(Boolean)), ndcg: ideal ? dcg / ideal : 0 };
}
export function snapshot(data, start, end) {
  const from = +new Date(start),
    until = +new Date(end);
  const orders = new Map(data.orders.map(o => [o.id, o]));
  const history = new Map(),
    purchased = new Map(),
    pop = new Map(),
    targets = new Map();
  for (const e of data.events) {
    const t = Date.parse(e.at);
    if (t >= until) continue;
    const ids = e.orderId ? orders.get(e.orderId).items.map(i => i.productId) : [e.productId];
    if (t >= from) {
      if (e.type === 'purchase' && !targets.has(e.userId)) targets.set(e.userId, new Set(ids));
      continue;
    }
    if (!model.weights[e.type]) continue;
    if (!history.has(e.userId)) history.set(e.userId, []);
    for (const id of ids) {
      history.get(e.userId).push({ id, type: e.type });
      if (e.type !== 'purchase') continue;
      if (!purchased.has(e.userId)) purchased.set(e.userId, new Set());
      purchased.get(e.userId).add(id);
      if (t >= from - 30 * day) { if (!pop.has(id)) pop.set(id, new Set());
        pop.get(id).add(e.sessionId); }
    }
  }
  const candidates = data.products.filter(p => p.visible && p.stock > 0).map(p => p.id).sort((a, b) => (pop.get(b)?.size || 0) - (
    pop.get(a)?.size || 0) || a.localeCompare(b));
  return [...targets].flatMap(([userId, target]) => {
    const available = candidates.filter(id => !purchased.get(userId)?.has(id));
    const eligible = new Set([...target].filter(id => available.includes(id)));
    return eligible.size ? [{ userId, available, target: eligible, history: history.get(userId) || [] }] : [];
  });
}
// Bản tham chiếu độc lập để kiểm tra công thức khi máy thiếu Python.
export function referenceRanker(products) {
  const docs = products.map(p => (p.category + ' ' + p.author + ' ' + p.description).toLowerCase().match(/[\p{L}\p{N}_]{2,}/gu) ||
    []);
  const df = new Map();
  for (const doc of docs)
    for (const t of new Set(doc)) df.set(t, (df.get(t) || 0) + 1);
  const vec = new Map(docs.map((doc, i) => {
    const v = new Map();
    for (const t of doc) v.set(t, (v.get(t) || 0) + 1 + Math.log((1 + docs.length) / (1 + df.get(t))));
    const norm = Math.hypot(...v.values());
    for (const [t, c] of v) v.set(t, c / norm);
    return [products[i].id, v];
  }));
  return (row, weights) => {
    const profile = new Map();
    for (const e of row.history)
      for (const [t, x] of vec.get(e.id)) profile.set(t, (profile.get(t) || 0) + x * weights[e.type]);
    const norm = Math.hypot(...profile.values()) || 1;
    return row.available.map(id => [id, Number(([...vec.get(id)].reduce((s, [t, x]) => s + x * (profile.get(t) || 0), 0) / norm)
      .toFixed(10))]).filter(([, s]) => s > 0).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 5).map(([
      id]) => id);
  };
}
async function score(rows, rank) {
  let hr = 0,
    ndcg = 0;
  for (const r of rows) {
    const ids = [...new Set([...await rank(r), ...r.available])].slice(0, 5);
    const m = metrics(ids, r.target);
    hr += m.hr;
    ndcg += m.ndcg;
  }
  return { hr: hr / rows.length, ndcg: ndcg / rows.length };
}
export async function evaluate(service = false) {
  const data = fixture(),
    cat = new Map(data.categories.map(c => [c.id, c.name]));
  const products = data.products.map(p => ({ ...p, category: cat.get(p.categoryId) }));
  const ref = referenceRanker(products),
    split1 = data.events[3500].at,
    split2 = data.events[4250].at;
  const val = snapshot(data, split1, split2);
  const grid = [
      [1, 3, 5],
      [1, 1, 1],
      [1, 2, 4]
    ],
    scores = [];
  for (const [v, a, p] of grid) {
    const weights = { view_product: v, add_to_cart: a, purchase: p };
    scores.push({ weights, ...await score(val, r => ref(r, weights)) });
  }
  scores.sort((a, b) => b.ndcg - a.ndcg || b.hr - a.hr);
  console.log('Hiệu chỉnh', val.length, JSON.stringify(scores));
  const best = scores[0].weights;
  if (JSON.stringify(best) !== JSON.stringify(model.weights)) throw Error(
    'Cần khóa cấu hình thắng trên tập hiệu chỉnh trong ai/model.json trước khi chạy tập cuối.');
  const test = snapshot(data, split2, data.end);
  const rank = async row => {
    if (!service) return ref(row, best);
    const response = await fetch(new URL('/internal/rank', process.env.AI_URL), { method: 'POST',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ products, history: row.history,
        candidates: row.available }) });
    if (!response.ok) throw Error('FastAPI ' + response.status);
    const answer = await response.json();
    if (answer.version !== model.version) throw Error('Sai phiên bản mô hình.');
    const expected = ref(row, best);
    if (JSON.stringify(answer.ranks.map(r => r.id)) !== JSON.stringify(expected)) {
      throw Error('Thứ tự scikit-learn khác bản tham chiếu ở ' + row.userId);
    }
    return answer.ranks.map(r => r.id);
  };
  const rows = ['dataset,seed,split,cutoff,method,version,engine,eligible_users,hit_rate_at_5,ndcg_at_5'];
  for (const [method, version, engine, fn] of [
      ['popular', 'popular-v1', 'node', () => []],
      ['personalized', model.version, service ? 'sklearn' : 'js-reference', rank]
    ]) {
    const m = await score(test, fn);
    rows.push(['synthetic', data.seed, '70/15/15', split2, method, version, engine, test.length, m.hr.toFixed(6), m.ndcg
      .toFixed(6)
    ].join(','));
  }
  const name = service ? 'evaluation-sklearn.csv' : 'evaluation-reference.csv';
  await writeFile(new URL('../reports/' + name, import.meta.url), rows.join('\n') + '\n');
  console.log(rows.join('\n'));
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await evaluate(process.argv.includes(
'--service'));
