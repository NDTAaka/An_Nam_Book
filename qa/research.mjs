import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const { LAB_URL: host, SIM_ADMIN_EMAIL: email, SIM_ADMIN_PASSWORD: password } = process.env;
assert(email && password && /^http:\/\/127\.0\.0\.1:\d+$/.test(host) && !host.endsWith(':5173'));
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
const errors = [];
try {
  const page = await browser.newPage({ locale: 'vi-VN' });
  page.setDefaultTimeout(20000);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('response', (r) => {
    if (r.url().startsWith(host + '/api/') && r.status() >= 400)
      errors.push([r.status(), new URL(r.url()).pathname]);
  });
  const button = (name) => page.getByRole('button', { name, exact: true });
  await page.goto(host + '/admin/ai-evaluation');
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Mật khẩu', { exact: true }).fill(password);
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/login')),
    button('Đăng nhập').click(),
  ]);
  await page.goto(host + '/admin/ai-evaluation');
  await page
    .getByText(/Dữ liệu mô phỏng/)
    .first()
    .waitFor();
  await button('Đánh giá ngoại tuyến').click();
  await page.locator('table').getByText('Kết hợp', { exact: true }).first().waitFor();
  for (const exportType of ['CSV', 'Excel']) {
    const [file] = await Promise.all([page.waitForEvent('download'), button(exportType).click()]);
    assert.equal(await file.failure(), null);
    console.log('PASS', file.suggestedFilename());
  }
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(host + '/admin/ai-evaluation');
    await button('Đánh giá ngoại tuyến').click();
    await page.getByLabel('Tập kiểm thử').selectOption('cold');
    await page.locator('table').getByText('Kết hợp', { exact: true }).first().waitFor();
    await page.locator('.lab-chart svg').first().waitFor({ state: 'attached' });
    assert(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      'Đánh giá ' + width,
    );
    await button('Thử nghiệm A/B').click();
    await button('Tạo thử nghiệm').waitFor();
    await page.goto(host + '/admin/customer-segments');
    await page.getByLabel('Nhóm RFM').selectOption('champions');
    await button('Xem trước chiến dịch').click();
    await page.locator('dialog').waitFor();
    await page.keyboard.press('Escape');
    await page.locator('dialog').waitFor({ state: 'hidden' });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'RFM ' + width);
    await page.goto(host + '/admin/analytics');
    for (const tab of [
      'Hành vi khách hàng',
      'Hành trình mua hàng',
      'Sản phẩm',
      'Tìm kiếm',
      'Giỏ hàng',
      'Hiệu quả gợi ý AI',
    ]) {
      await page.locator('.lab-tabs').getByText(tab, { exact: true }).click();
      if (tab === 'Sản phẩm') await page.getByRole('heading',{name:'Sách xem nhiều nhưng ít đơn'}).waitFor();
    }
    await page.getByRole('heading', { name: 'Hiệu quả gợi ý', exact: true }).waitFor();
    console.log('PASS dữ liệu thực nghiệm trên trình duyệt', width);
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
