import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const { JOURNEY_URL: host, QA_ADMIN_EMAIL: email, QA_ADMIN_PASSWORD: password } = process.env;
assert(host && email && password, 'Cần JOURNEY_URL và tài khoản quản trị thử nghiệm.');
const url = new URL(host);
assert(['localhost','127.0.0.1'].includes(url.hostname) && url.port && url.port !== '5173',
  'Dùng cổng riêng của môi trường QA cục bộ.');
const routes = [
  'dashboard', 'books', 'categories', 'authors', 'publishers', 'inventory', 'orders',
  'customers', 'coupons', 'reviews', 'banners', 'posts', 'reports', 'analytics',
  'recommendations','customer-segments','ai-evaluation','payments', 'users', 'settings'
];
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
  const page = await browser.newPage({ locale:'vi-VN' });
  const errors = [];
  page.setDefaultTimeout(20000);
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => {
    if (m.type() === 'error' && !m.text().includes('net::ERR_NETWORK_ACCESS_DENIED')) errors.push(m.text());
  });
  page.on('response', r => {
    if (r.status() >= 400 && new URL(r.url()).origin === url.origin)
      errors.push(r.status() + ' ' + new URL(r.url()).pathname);
  });
  await page.goto(host + '/admin');
  await page.getByLabel('Email',{exact:true}).fill(email);
  await page.getByLabel('Mật khẩu',{exact:true}).fill(password);
  await page.getByRole('button',{name:'Đăng nhập',exact:true}).click();
  await page.locator('.ans .metric').first().waitFor();
  for (const width of [1440,768,390]) {
    await page.setViewportSize({width,height:900});
    for (const route of routes) {
      await page.goto(host + '/admin/' + route, {waitUntil:'domcontentloaded'});
      await page.locator('.ans main .card').first().waitFor();
      await page.locator('.loading').first().waitFor({state:'hidden'});
      assert.equal(await page.locator('aside [aria-current=page]').getAttribute('href'), '/admin/' + route);
      assert.equal(await page.locator('[role=alert]').count(), 0, route);
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), route + ' ' + width);
    }
    console.log('PASS', routes.length, 'trang quản trị', width);
  }
  await page.goto(host + '/admin/orders');
  const first = page.locator('a[href^="/admin/orders/"]').first();
  if ((await page.request.get(host + '/api/admin/orders?page=1').then(r => r.json())).total > 0) {
    await first.click();
    await page.locator('.history').waitFor();
    await page.reload();
    await page.locator('.history').waitFor();
    await page.emulateMedia({media:'print'});
    await page.evaluate(()=>document.body.classList.add('packing'));
    assert(await page.locator('.packing-title').isVisible());
    assert(!await page.locator('.history').isVisible());
    assert((await page.pdf({format:'A4'})).length > 1000);
  }
  await page.request.post(host + '/api/logout',{headers:{'X-An-Nam-Request':'1'}});
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
