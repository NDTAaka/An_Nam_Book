import { chromium } from 'playwright';
import assert from 'node:assert/strict';
const browser = await chromium.launch();
const host = 'http://127.0.0.1';
const errors = [];
async function page() {
  const context = await browser.newContext({ locale: 'vi-VN' });
  const p = await context.newPage();
  p.on('pageerror', e => errors.push(e.message));
  return p;
}
async function login(p, email) {
  await p.goto(host + '/#/dang-nhap');
  await p.getByLabel('Email').fill(email);
  await p.getByLabel('Mật khẩu').fill(process.env.DEMO_PASSWORD);
  await p.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await p.getByRole('button', { name: /Đăng xuất/ }).waitFor();
}
try {
  const anon = await page();
  const routes = ['/', '/sach-moi', '/sach-ban-chay', '/danh-muc-sach', '/tin-sach', '/gioi-thieu'];
  const labels = ['Trang chủ','Sách mới','Sách bán chạy','Danh mục sách','Tin sách','Giới thiệu'];
  for (const width of [390,1440]) {
    await anon.setViewportSize({ width, height: 900 });
    for (const [index,path] of routes.entries()) {
      await anon.goto(host+path);
      await anon.reload();
      const menu = anon.getByRole('navigation', { name: 'Điều hướng chính' });
      await menu.waitFor();
      assert.deepEqual(await menu.getByRole('link').allTextContents(), labels);
      const current = menu.getByRole('link', { name: labels[index], exact: true });
      await current.waitFor();
      assert.equal(await current.getAttribute('aria-current'), 'page');
      assert(await current.isVisible());
      assert(await anon.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    }
  }
  await anon.goto(host+'/danh-muc-sach?goi-y=1');
  const card = anon.locator('.book-card').first();
  await card.scrollIntoViewIfNeeded();
  const click = anon.waitForResponse(r => r.url().endsWith('/api/events') && r.request().postDataJSON()?.type === 'click');
  await card.click();
  assert.equal((await click).status(), 200);
  await anon.getByRole('button', { name: 'Thêm vào giỏ' }).waitFor();
  const checks = [];
  for (const [email, category] of [
      ['ban0@demo.test', 'van-hoc'],
      ['ban1@demo.test', 'cong-nghe']
    ]) {
    const reader = await page();
    await login(reader, email);
    const rec = await (await reader.request.get(host + '/api/recommendations')).json();
    assert.match(rec.version, /^tfidf/);
    assert.equal(rec.items.length, 5);
    assert.equal(rec.items[0].categoryId, category);
    checks.push(rec.items.map(p => p.id));
  }
  assert.notDeepEqual(...checks);
  const buyer = await page();
  await login(buyer, 'ban2@demo.test');
  await buyer.goto(host + '/#/sach/S001');
  await buyer.getByLabel('Số lượng').fill('2');
  await buyer.getByRole('button', { name: 'Thêm vào giỏ' }).click();
  await buyer.getByText('Đã thêm vào giỏ.').waitFor();
  await buyer.getByRole('link', { name: 'Giỏ hàng', exact: true }).click();
  await buyer.reload();
  assert.match(await buyer.getByRole('heading', { name: /Tổng cộng/ }).innerText(), /160.000/);
  await buyer.getByLabel('Điện thoại').fill('0900000000');
  await buyer.getByLabel('Địa chỉ giao sách').fill('Địa chỉ kiểm thử');
  await buyer.getByRole('button', { name: 'Xác nhận đặt hàng' }).click();
  await buyer.getByRole('heading', { name: 'Chi tiết đơn hàng' }).waitFor();
  const admin = await page();
  await login(admin, 'admin@demo.test');
  await admin.getByRole('link', { name: 'Báo cáo', exact: true }).click();
  await admin.getByRole('heading', { name: 'Phễu mua hàng' }).waitFor();
  await admin.getByText('purchase', { exact: true }).first().waitFor();
  await admin.goto(host + '/#/sach/S001');
  await admin.reload();
  await admin.getByRole('heading', { name: 'Tên kiểm tra từ PostgreSQL', exact: true }).waitFor();
  assert.deepEqual(errors, []);
  console.log('PASS: Chromium, proxy, thẻ phổ biến, hai hồ sơ, giỏ sau reload, COD, dashboard, tên sách từ DB.');
} finally { await browser.close(); }
