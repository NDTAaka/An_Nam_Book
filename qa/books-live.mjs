import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { parseEnv } from 'node:util';
const { chromium } = createRequire(import.meta.url)('playwright');

// Only a restored QA database is allowed here. No emails or payment gateways.
const host = 'http://127.0.0.1:33272';
const test = parseEnv(readFileSync('.env', 'utf8'));
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
  const page = await browser.newPage({ locale: 'vi-VN' });
  const errors = [];
  const probe = await page.request.get(host + '/api/health');
  assert.match(probe.headers()['x-books-qa'] || '', /^book_qa_\d+$/, 'Cần máy chủ QA tách biệt');
  assert.equal(
    (await (await page.request.get(host + '/api/products/fahasa_262')).json()).featured,
    true,
    'Chạy scripts/books-qa.mjs trên bản khôi phục trước',
  );
  const fits = async () =>
    assert(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      'Tràn màn hình ' + page.url(),
    );
  page.setDefaultTimeout(12000);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.text().includes('net::ERR_NETWORK_ACCESS_DENIED')) errors.push(m.text());
  });
  page.on('response', (r) => {
    if (r.status() >= 400 && r.url().startsWith(host))
      errors.push(r.status() + ' ' + new URL(r.url()).pathname);
  });
  const goto = (path) => page.goto(host + path, { waitUntil: 'domcontentloaded' });
  const ready = async (selector) => {
    await page.locator(selector).first().scrollIntoViewIfNeeded();
    await page.waitForFunction((sel) => document.querySelector(sel)?.naturalWidth === 600, selector).catch(async e=>{
      console.error(page.url(),selector,await page.locator(selector).first().evaluate(i=>[i.src,i.naturalWidth,i.getBoundingClientRect()]),errors);
      throw e;
    });
    assert.equal(
      await page
        .locator(selector)
        .first()
        .evaluate((el) => getComputedStyle(el).objectFit),
      'contain',
    );
  };
  await goto('/admin');
  await page.getByLabel('Email', { exact: true }).fill(process.env.QA_ADMIN_EMAIL || 'admin@demo.test');
  await page
    .getByLabel('Mật khẩu', { exact: true })
    .fill(process.env.QA_ADMIN_PASSWORD || test.DEMO_PASSWORD);
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await page.locator('.ans .metric').first().waitFor();
  const catalog = '/admin/books?source=FAHASA&status=visible';
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await goto(catalog);
    await ready('tbody img.thumb');
    assert.match(await page.locator('.pager small').innerText(), /1000/);
    assert.equal(await page.locator('tbody tr').count(), 20);
    assert(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      'Tràn màn hình ' + width,
    );
    await page.getByRole('button', { name: 'Xem', exact: true }).first().click();
    await ready('.book-preview img');
    await page.locator('.book-preview li').first().waitFor();
    await page.getByLabel('Đóng', { exact: true }).last().click();
    await page.getByRole('button', { name: 'Sau', exact: true }).click();
    await page.locator('.pager span').filter({ hasText: '2 /' }).waitFor();
    console.log('PASS Admin, ảnh, AI và trang 2', width);
  }
  await page.setViewportSize({ width: 1440, height: 920 });
  await goto(catalog + '&q=fahasa_262');
  await page.getByRole('button', { name: 'Sửa', exact: true }).first().click();
  await page.locator('input[name=price]').fill('59000');
  const saved = page.waitForResponse((r) => r.url().endsWith('/api/admin/products/fahasa_262'));
  await page.getByRole('button', { name: 'Lưu thay đổi' }).click();
  assert.equal((await saved).status(), 200);
  await page.waitForLoadState('networkidle');
  await page.goto('about:blank');
  const headers = { 'X-An-Nam-Request': '1' };
  await page.request.post(host + '/api/logout', { headers });
  assert.equal(
    (
      await page.request.post(host + '/api/login', {
        headers,
        data: {
          email: 'ban1@demo.test',
          password: test.DEMO_PASSWORD,
        },
      })
    ).status(),
    200,
  );
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 900 });
    for (const path of ['/', '/danh-muc-sach', '/sach-moi', '/sach/fahasa_262', '/sach/fahasa_465']) {
      await goto(path);
      if (path==='/') await page.waitForLoadState('networkidle');
      await ready(path.startsWith('/sach/')?'.gallery-stage img.printed-cover':'.book-display img.printed-cover');
      await fits();
      assert(!(await page.locator('main').innerText()).match(/NaN|undefined|\bnull\b|−0%/));
      if (path.endsWith('262')) {
        assert.match(
          await page.locator('.purchase .price-line').innerText(),
          /59\.000[\s\S]*69\.000[\s\S]*14%/,
        );
        assert((await page.locator('.book-description').innerText()).length > 100);
      }
      if (path.endsWith('465'))
        assert.equal(await page.locator('.purchase del,.purchase .price-line small').count(), 0);
      if (path === '/danh-muc-sach') {
        assert.equal(await page.locator('.book-card').count(), 20);
        assert.match(await page.locator('.result-count').innerText(), /1000/);
      }
    }
    console.log('PASS trang chủ, danh mục, sách mới, chi tiết có/không giảm giá', width);
  }
  await goto('/danh-muc-sach');
  await page.locator('input[name=min]').fill('35000');
  await page.locator('input[name=max]').fill('90000');
  await page.locator('select[name=sort]').selectOption('asc');
  await page.locator('input[name=discount]').check();
  await page.getByRole('button', { name: 'Áp dụng' }).click();
  await page.waitForURL(/discount=1/);
  await page.getByText('Trang sau →').click();
  await page.locator('.shelf-pages span').filter({ hasText: 'Trang 2 /' }).waitFor();
  assert.match(page.url(), /min=35000.*max=90000.*sort=asc.*discount=1.*page=2/);
  const input = page.locator('.header-search input');
  await input.click();
  await input.fill('sasaki va miyano');
  await ready('.suggest-cover img');
  await page.locator('[role=option]').filter({ hasText: 'Sasaki Và Miyano' }).first().click();
  await page.waitForURL(/sach\/fahasa_262/);
  await ready('.gallery img');
  console.log('PASS chuyển trang kèm bộ lọc và gợi ý không dấu');
  await goto('/danh-muc-sach?q=dragon+ball');
  await ready('.book-display img');
  const tile = page.locator('.book-tile').first();
  const button = tile.locator('.favorite');
  if ((await button.getAttribute('aria-pressed')) === 'false') await button.click();
  await tile.locator('[aria-pressed=true]').waitFor();
  await tile.getByRole('button', { name: /Thêm vào giỏ/ }).click();
  await tile.getByText('Đã thêm vào giỏ.').waitFor();
  try {
    for (const [path, selector] of [
      ['/gio-hang', '.cart-product img.printed-cover'],
      ['/thanh-toan', '.checkout-lines img.receipt-cover'],
      ['/tai-khoan?muc=yeu-thich', 'img.printed-cover'],
      ['/tai-khoan?muc=don-mua', '.purchased-books img.printed-cover'],
    ]) {
      await goto(path);
      await ready(selector);
      await fits();
    }
    await page.locator('.purchase-card a').first().click();
    await ready('.receipt-line img.receipt-cover');
    await goto('/sach-ban-chay?ky=tat-ca');
    await page.locator('.sales-list, .notice').first().waitFor();
    console.log('PASS yêu thích, giỏ, thanh toán, đơn mua, lịch sử và bán chạy');
  } finally {
    await goto('/gio-hang');
    await page.getByRole('button', { name: 'Xóa', exact: true }).first().click();
    await page.getByText('Giỏ hàng đang trống.', { exact: false }).first().waitFor();
  }
  await goto('/sach/fahasa_15');
  await page.getByRole('button', { name: 'Mua ngay', exact: true }).click();
  await page.waitForURL(/thanh-toan/);
  await ready('.checkout-lines img.receipt-cover');
  await page.getByLabel('Chọn địa chỉ', { exact: true }).selectOption('');
  await page.getByLabel('Tên người nhận').fill('Kiểm thử QA');
  await page.getByLabel('Số điện thoại').fill('0900000000');
  for (const label of ['Tỉnh/thành phố', 'Xã/phường/đặc khu']) {
    await page.getByLabel(label, { exact: true }).click();
    await page.locator('.unit-options [role=option]').first().click();
  }
  await page.getByLabel('Địa chỉ chi tiết').fill('Số 1');
  await page.getByLabel('Lưu vào sổ địa chỉ').uncheck();
  await page.getByRole('button', { name: 'Xác nhận đặt hàng', exact: true }).click();
  await page.getByText('Đặt hàng thành công').waitFor();
  await page.getByText('Xem đơn hàng', { exact: true }).click();
  await ready('.receipt-line img.receipt-cover');
  assert.match(await page.locator('.receipt-line').first().innerText(), /24\.000/);
  console.log('PASS mua ngay và đặt COD trên Chrome QA');
  const orderId = new URL(page.url()).pathname.split('/').at(-1);
  assert.match(orderId, /^[a-f0-9-]{36}$/);
  await page.goto('about:blank');
  await page.request.post(host + '/api/logout', { headers });
  const session = await page.request.post(host + '/api/login', {
    headers, data: {email:process.env.QA_ADMIN_EMAIL || 'admin@demo.test', password:process.env.QA_ADMIN_PASSWORD || test.DEMO_PASSWORD}
  });
  assert.equal(session.status(), 200);
  for(const status of ['confirmed','preparing','shipping','delivered','completed']) {
    const response = await page.request.patch(host + '/api/admin/orders/' + orderId, {headers,data:{status}});
    assert.equal(response.status(),200,status);
  }
  await goto('/sach-ban-chay?ky=tat-ca');
  await ready('.sales-list .printed-cover');
  assert.match(await page.locator('.sales-list .book-title').first().innerText(),/Dragon Ball Super/);
  console.log('PASS xếp hạng đơn COD đã hoàn thành trên QA');
  assert.deepEqual(errors, []);
  console.log('PASS không có lỗi console, trang hay HTTP nội bộ');
} finally {
  await browser.close();
}
