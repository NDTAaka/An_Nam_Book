const queue = [];
let timer,
  sending,
  attempts = 0,
  enabled = false,
  identity;
const page = () =>
  ({
    '': 'home',
    sach: 'detail',
    'gio-hang': 'cart',
    'tai-khoan': 'account',
    'thanh-toan': 'checkout',
    'danh-muc-sach': 'catalog',
  })[location.pathname.split('/')[1]] || 'other';
export function configure(session) {
  const owner = session.user?.id || 'guest';
  enabled =
    session.analytics !== false &&
    (!session.user || session.user.role === 'customer') &&
    !navigator.globalPrivacyControl;
  if (!enabled || identity !== owner) queue.length = 0;
  identity = owner;
}
export function track(type, data = {}) {
  if (!enabled || location.pathname.startsWith('/admin')) return;
  const eventId = data.eventId || crypto.randomUUID();
  if (!queue.some((e) => e.eventId === eventId))
    queue.push({
      ...data,
      type,
      eventId,
      pageType: page(),
      device: innerWidth < 640 ? 'mobile' : innerWidth < 1024 ? 'tablet' : 'desktop',
    });
  if (queue.length > 200) queue.shift();
  if (!timer) timer = setTimeout(flush, 60);
}
export const hasPendingViews = () => enabled && queue.some(e => e.type === 'view_product');
// A reader can return home before the 60 ms batch (or an earlier batch) has finished.
export async function flushViews() {
  while (hasPendingViews()) {
    await flush();
    if (attempts) break;
  }
}
export function flush() {
  clearTimeout(timer);
  timer = null;
  if (sending || !queue.length || !enabled) return sending;
  sending = sendBatch();
  return sending;
}
async function sendBatch() {
  const events = queue.slice(0, 20);
  try {
    const response = await fetch('/api/events/batch', {
      method: 'POST',
      keepalive: true,
      headers: {
        'Content-Type': 'application/json',
        'X-An-Nam-Request': '1',
      },
      body: JSON.stringify({ events }),
      signal: AbortSignal.timeout(6000),
    });
    if (!response.ok) throw Error();
    for (const event of events) {
      const i = queue.indexOf(event);
      if (i >= 0) queue.splice(i, 1);
    }
    attempts = 0;
  } catch {
    attempts++;
  } finally {
    sending = null;
    if (queue.length) timer = setTimeout(flush, Math.min(30000, 100 * 2 ** attempts));
  }
}
addEventListener('online', flush);
addEventListener('pagehide', flush);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) flush();
});
