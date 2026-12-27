import assert from 'node:assert/strict';

const { LAB_URL: host, SIM_ADMIN_EMAIL: email, SIM_ADMIN_PASSWORD: password } = process.env;
assert(email && password && /^http:\/\/127\.0\.0\.1:\d+$/.test(host) && !host.endsWith(':5173'));
const actor = () => {
  const cookies = new Map();
  return async (path, data) => {
    const response = await fetch(host + '/api/' + path, {
      headers: {
        'Content-Type': 'application/json',
        'X-An-Nam-Request': '1',
        Cookie: [...cookies.values()].join('; '),
      },
      method: data ? 'POST' : 'GET',
      body: JSON.stringify(data),
      signal: AbortSignal.timeout(20000),
    });
    for (const item of response.headers.getSetCookie()) cookies.set(item.split('=')[0], item.split(';')[0]);
    assert(response.ok, path + ' ' + response.status);
    return response.json();
  };
};
const guest = actor(),
  admin = actor();
await admin('login', { email, password });
const info = await admin('admin/ai-evaluation');
assert(info.simulation, 'Dùng riêng trên cơ sở dữ liệu mô phỏng.');
const calls = [
  [admin, 'admin/behavior?from=2026-09-01&to=2026-12-16'],
  [guest, 'recommendations/personalized'],
  [actor, 'recommendations/personalized', true],
];
for (const [request, path, unique] of calls) {
  const times = [];
  let hits = 0;
  for (let i = 0; i <= 50; i++) {
    const call = unique ? request() : request;
    const start = performance.now();
    const result = await call(path);
    const duration = performance.now() - start;
    if (result.items) assert(!result.degraded && result.items.length);
    if (i === 0) continue;
    times.push(duration);
    if (result.cached) hits++;
  }
  times.sort((a, b) => a - b);
  console.log(path, unique ? 'mỗi lượt một khách' : 'giữ cookie', {
    n: times.length,
    cacheHit: hits,
    p50: times[24].toFixed(2),
    p95: times[47].toFixed(2),
  });
}
