export function dateRange(from, to) {
  const parse = value => {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw Error('Ngày không hợp lệ.');
    const midnight = Date.parse(value + 'T00:00:00Z');
    if (!Number.isFinite(midnight) || new Date(midnight).toISOString().slice(0, 10) !== value) throw Error(
    'Ngày không hợp lệ.');
    return midnight - 7 * 3600000;
  };
  const start = parse(from),
    last = parse(to);
  if (start > last) throw Error('Ngày bắt đầu phải trước ngày kết thúc.');
  return { gte: new Date(start), lt: new Date(last + 86400000) };
}
export function summarize(events, clickedIds) {
  const sessions = new Map(),
    views = new Map(),
    impressions = new Set();
  const clicked = new Set(clickedIds ?? events.filter(e => e.type === 'click').map(e => e.impressionId));
  for (const e of [...events].sort((a, b) => new Date(a.at) - new Date(b.at) || a.id.localeCompare(b.id))) {
    const state = sessions.get(e.sessionId) || { stage: 0, time: 0 };
    const time = +new Date(e.at);
    if (e.type === 'view_product') {
      views.set(e.productId, (views.get(e.productId) || 0) + 1);
      if (!state.stage) { state.stage = 1;
        state.time = time; }
    }
    if (time > state.time && ((e.type === 'add_to_cart' && state.stage === 1) || (e.type === 'purchase' && state.stage ===
      2))) { state.stage++;
      state.time = time; }
    if (e.type === 'impression') impressions.add(e.id);
    sessions.set(e.sessionId, state);
  }
  const count = n => [...sessions.values()].filter(s => s.stage >= n).length;
  const viewed = count(1),
    added = count(2),
    bought = count(3);
  const clicks = [...impressions].filter(id => clicked.has(id)).length;
  return { viewed, added, bought, conversion: viewed ? bought / viewed : 0, impressions: impressions.size, clicked: clicks,
    ctr: impressions.size ? clicks / impressions.size : 0, top: [...views].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 10).map(([productId, count]) => ({ productId, count })) };
}
