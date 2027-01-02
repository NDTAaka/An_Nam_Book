import { chromium } from 'playwright';
import assert from 'node:assert/strict';

const host = process.env.JOURNEY_URL;
assert(/^http:\/\/127\.0\.0\.1:\d+$/.test(host) && !host.endsWith(':5173'));
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
  const p = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const sent = [],
    rejected = [],
    errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('request', (r) => {
    if (r.url().endsWith('/events/batch')) sent.push(...r.postDataJSON().events);
  });
  await p.route('**/api/events/batch', async (route) => {
    const response = await route.fetch();
    assert(response.ok());
    rejected.push(...(await response.json()).rejected);
    await route.fulfill({ response });
  });
  p.on('response', (r) => {
    if (r.url().startsWith(host + '/api/') && r.status() >= 400) errors.push(r.url());
  });
  const data = p.waitForResponse((r) => new URL(r.url()).pathname.endsWith('/recommendations/personalized'));
  await p.goto(host);
  const { recommendationId, personalized, items } = await (await data).json();
  assert(recommendationId);
  assert.equal(personalized, false);
  assert.equal(new Set(items.map(book => book.id)).size, items.length);
  const link = p
    .locator('section')
    .filter({ has: p.locator('a[href="/danh-muc-sach?goi-y=1"]') })
    .filter({ has: p.getByRole('heading', { name: 'Có thể bạn sẽ thích', exact: true }) })
    .locator('a[href^="/sach/"]')
    .first();
  await link.waitFor({ state: 'attached' });
  const shown = () => sent.filter((e) => e.type === 'impression' && e.recommendationId === recommendationId);
  await p.waitForLoadState('networkidle');
  assert.equal(shown().length, 0);
  assert.equal(await p.locator('a[href="/lich-su-xem"]').count(), 0);
  await link.scrollIntoViewIfNeeded();
  await p.waitForLoadState('networkidle');
  await p.waitForTimeout(550);
  assert(shown().length > 0);
  await p.evaluate(() => window.scrollTo(0, 0));
  await link.scrollIntoViewIfNeeded();
  const detail = p.waitForResponse(
    (r) =>
      r.url().endsWith('/events/batch') &&
      r
        .request()
        .postDataJSON()
        .events.some((e) => e.type === 'view_product'),
    { timeout: 9000 },
  );
  await link.click();
  await detail;
  await p.waitForURL('**/sach/*');
  await p.waitForLoadState('networkidle');
  assert.equal(new Set(shown().map((e) => e.productId)).size, shown().length);
  console.log(sent.map((e) => e.type));
  assert.equal(
    sent.filter((e) => e.type === 'click' && shown().some((s) => s.eventId === e.impressionId)).length,
    1,
  );
  assert(sent.some((e) => e.type === 'view_product'));
  const viewed = new URL(p.url()).pathname;
  await p.locator('a.brand').click();
  const history = p.locator('section:has(a[href="/lich-su-xem"])');
  await history.locator('.book-card').first().waitFor();
  assert.deepEqual(await history.locator('.book-card').evaluateAll(links => links.map(a => a.pathname)), [viewed]);
  assert.equal(await history.locator('button[aria-label="Sách tiếp theo"]').count(), 0);
  assert.deepEqual(errors, []);
  assert.deepEqual(rejected, []);
  console.log('PASS thẻ ngoài màn hình, xem lại, nhấp và mở chi tiết');
} finally {
  await browser.close();
}
