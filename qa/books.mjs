import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { parseEnv } from 'node:util';
import { chromium } from 'playwright';

// The browser test uses the separate local QA server only. No orders, emails or gateway calls.
const host = 'http://127.0.0.1:33272';
const test = parseEnv(readFileSync('.env', 'utf8'));
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
  const page = await browser.newPage({ locale: 'vi-VN' });
  const errors = [];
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
    await page.waitForFunction((sel) => document.querySelector(sel)?.naturalWidth === 600, selector);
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
  const drafts = '/admin/books?source=FAHASA&status=draft&missing=price';
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await goto(drafts);
    await ready('tbody img.thumb');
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
  const id = await page
    .locator('tbody input[type=checkbox]')
    .first()
    .getAttribute('aria-label')
    .then((x) => x.slice(5));
  const file = page.locator('.business-tools input[type=file]');
  await file.setInputFiles({
    name: 'gia.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('Mã sách,Giá bán,Tồn kho\r\n' + id + ',76000,12'),
  });
  await page.locator('.price-preview').waitFor();
  await page.getByRole('button', { name: 'Xác nhận', exact: true }).click();
  await page.getByRole('alert').filter({ hasText: 'Đã cập nhật' }).waitFor();
  const row = (await (await page.request.get(host + '/api/admin/books?q=' + id)).json()).rows.find(
    (b) => b.id === id,
  );
  assert.equal(row.price, 76000);
  assert.equal(row.stock, 12);
  assert.equal(row.publication, 'DRAFT');
  console.log('PASS cập nhật bằng CSV trên QA');
  const Excel = createRequire(process.cwd() + '/web/package.json')('exceljs');
  const excel = new Excel.Workbook();
  const sheet = excel.addWorksheet('Giá và tồn');
  sheet.addRows([
    ['Mã sách', 'Giá bán', 'Tồn kho', 'Giá niêm yết'],
    [id, 78000, 8, 90000],
  ]);
  await file.setInputFiles({
    name: 'gia.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: Buffer.from(await excel.xlsx.writeBuffer()),
  });
  await page.locator('.price-preview').waitFor();
  const save = page.waitForResponse((r) => r.url().endsWith('/api/admin/books/business'));
  await page.getByRole('button', { name: 'Xác nhận', exact: true }).click();
  assert.equal((await save).status(), 200);
  const updated = (await (await page.request.get(host + '/api/admin/books?q=' + id)).json()).rows.find(
    (b) => b.id === id,
  );
  assert.equal(updated.price, 78000);
  assert.equal(updated.stock, 8);
  assert.equal(updated.publication, 'DRAFT');
  console.log('PASS nhập Excel và giữ nguyên bản nháp');
  await goto('/admin/books?source=FAHASA&q=' + id);
  await page.getByRole('button', { name: 'Sửa', exact: true }).first().click();
  await page.getByLabel('Xác nhận danh mục AI đề xuất').check();
  await page.getByLabel('Đang kinh doanh').check();
  const publish = page.waitForResponse((r) => r.url().endsWith('/api/admin/products/' + id));
  await page.getByRole('button', { name: 'Lưu thay đổi' }).click();
  assert.equal((await publish).status(), 200);
  const live = await page.request.get(host + '/api/products/' + id);
  assert.equal((await live.json()).price, 78000);
  console.log('PASS duyệt danh mục và đăng bán trong QA');
  const r = await page.request.get(host + '/api/products');
  const books = await r.json();
  assert(books.length > 0 && books.length < 20 && books.every((b) => b.id.startsWith('fahasa_')));
  for (const path of [
    '/',
    '/sach-moi',
    '/danh-muc-sach',
    '/danh-muc-sach?q=' + encodeURIComponent(books[0].name),
    '/sach/' + books[0].id,
  ]) {
    await goto(path);
    await ready('img.printed-cover');
    console.log('PASS ảnh cửa hàng', path.split('?')[0]);
  }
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
  const cart = host + '/api/cart/' + id;
  const add = await page.request.post(cart, { headers, data: { quantity: 1, eventId: crypto.randomUUID() } });
  assert.equal(add.status(), 200);
  try {
    for (const [path, selector] of [
      ['/gio-hang', '.cart-product img.printed-cover'],
      ['/thanh-toan', '.checkout-lines img.receipt-cover'],
      ['/tai-khoan?muc=yeu-thich', 'img.printed-cover'],
      ['/tai-khoan?muc=don-mua', '.purchased-books img.printed-cover'],
    ]) {
      await goto(path);
      await ready(selector);
      console.log('PASS ảnh tài khoản QA', path);
    }
    await page.locator('.purchase-card a').first().click();
    await ready('.receipt-line img.receipt-cover');
    await goto('/sach-ban-chay?ky=tat-ca');
    await page.getByRole('heading', { name: 'Sách bán chạy', exact: true }).first().waitFor();
  } finally {
    await page.request.delete(cart, { headers });
  }
  assert.deepEqual(errors, []);
  console.log('PASS không có lỗi console, trang hay HTTP nội bộ');
} finally {
  await browser.close();
}
