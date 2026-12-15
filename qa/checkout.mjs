import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright';
import { pathToFileURL } from 'node:url';

export async function checkoutFlow(buyer, host, email = 'ban2@demo.test') {
  const mark = randomUUID().slice(0,8), rural = 'Thôn Đồng Mới ' + mark;
  const click = name => buyer.getByRole('button', { name, exact: true }).click();
  const link = name => buyer.getByRole('link', { name, exact: true }).click();
  const field = name => buyer.getByLabel(name, { exact: true });
  const addresses = () => buyer.goto(host+'/tai-khoan?muc=dia-chi');
  const card = name => buyer.locator('.address-card').filter({ hasText: name });
  await buyer.goto(host+'/');
  await buyer.getByRole('button',{name:'Tài khoản',exact:true}).hover();
  await link('Đăng nhập');
  await buyer.waitForURL('**/dang-nhap');
  await field('Email').fill(email);
  await field('Mật khẩu').fill(process.env.DEMO_PASSWORD);
  await click('Đăng nhập');
  await buyer.waitForURL(host+'/');
  await buyer.goto(host+'/tai-khoan');
  assert.ok(await buyer.getByLabel(/^Email/).getAttribute('readonly') !== null);
  await field('Số điện thoại').fill('0900000000');
  await click('Lưu thay đổi');
  await buyer.getByText('Đã lưu thông tin cá nhân.').waitFor();
  await link('Sổ địa chỉ');
  for (const [suffix, detail] of [['A','Ngõ 12 ' + mark],['B',rural]]) {
    await click('Thêm địa chỉ mới');
    await field('Tên người nhận').fill('Bạn đọc ' + suffix + mark);
    await field('Tỉnh/thành phố').fill('ha noi');
    await field('Tỉnh/thành phố').press('Enter');
    await field('Xã/phường/đặc khu').fill('ba dinh');
    await field('Xã/phường/đặc khu').press('Enter');
    if (suffix === 'B') {
      await field('Tỉnh/thành phố').fill('cao bang');
      await field('Tỉnh/thành phố').press('Enter');
      assert.equal(await field('Xã/phường/đặc khu').inputValue(), '');
      await field('Xã/phường/đặc khu').click();
      await field('Xã/phường/đặc khu').press('Enter');
    }
    await field('Địa chỉ chi tiết').fill(detail);
    await click('Lưu địa chỉ'); await card(detail).waitFor();
  }
  await card(rural).getByRole('button', {name:'Đặt mặc định'}).click();
  await card(rural).getByText('Mặc định',{exact:true}).waitFor();
  await buyer.goto(host+'/sach/S001');
  await click('Thêm vào giỏ hàng');
  await buyer.getByText('Đã thêm vào giỏ.').waitFor();
  await link('Giỏ hàng');
  await buyer.getByRole('button',{ name:/Tăng số lượng/ }).click();
  await buyer.waitForFunction(() => document.querySelector('.stepper output')?.textContent === '2');
  await buyer.reload();
  assert.equal(await buyer.locator('.stepper output').innerText(), '2');
  await buyer.setViewportSize({width:390,height:844});
  assert.ok(await buyer.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await link('Tiến hành thanh toán');
  const selector = field('Chọn địa chỉ');
  assert.match(await selector.locator('option:checked').innerText(), new RegExp(rural));
  await selector.selectOption({ label: 'Bạn đọc A'+mark+' · Ngõ 12 '+mark+', Phường Ba Đình, Thành phố Hà Nội' });
  assert.match(await buyer.locator('.delivery-text').innerText(), /Ngõ 12/);
  const admin = await buyer.context().browser().newContext({extraHTTPHeaders:{'X-An-Nam-Request':'1'}});
  const adminApi = admin.request, bookUrl = host+'/api/admin/products/S001';
  const login = await adminApi.post(host+'/api/login',{data:{email:'admin@demo.test',password:process.env.DEMO_PASSWORD}});
  assert.ok(login.ok());
  const book = await (await adminApi.get(host+'/api/products/S001')).json();
  const editBook = async fields => {
    const response = await adminApi.put(bookUrl,{data:{...book, releasedAt:book.releasedAt?.slice(0,10), ...fields}});
    assert.ok(response.ok());
  };
  try {
    await editBook({stock:0});
    await click('Xác nhận đặt hàng');
    await buyer.getByText(/Sách đã hết hàng/).waitFor();
    await link('← Quay lại giỏ hàng');
    await buyer.getByText(/Sách đã hết hàng/).waitFor();
    assert.ok(await buyer.getByRole('button',{name:'Tiến hành thanh toán'}).isDisabled());
    await editBook({stock:book.stock});
    await buyer.reload();
    await link('Tiến hành thanh toán');
    await buyer.getByRole('button',{name:'Xác nhận đặt hàng',exact:true}).waitFor();
    await editBook({price:book.price+1000});
    await click('Xác nhận đặt hàng');
    await buyer.getByRole('button',{name:'Xác nhận đặt hàng với thay đổi trên'}).waitFor();
    assert.match(await buyer.locator('.problem').innerText(),/giá.*→/);
    assert.match(await buyer.locator('.delivery-text').innerText(),new RegExp('Ngõ 12 '+mark));
    // The first POST commits, but the client never receives its response.
    await buyer.route('**/api/orders', async route => {
      const response = await route.fetch();
      assert.equal(response.status(), 200);
      await route.abort('failed');
    }, { times: 1 });
    await click('Xác nhận đặt hàng với thay đổi trên');
    await buyer.getByText(/Không thể kết nối với máy chủ/).waitFor();
    await click('Xác nhận đặt hàng với thay đổi trên');
    await buyer.getByRole('heading',{ name:'Đặt hàng thành công' }).waitFor();
  } finally {
    // Restore the temporary price without undoing the stock decrement from a successful order.
    const latest = await (await adminApi.get(host+'/api/products/S001')).json();
    await editBook({price:book.price,stock:latest.stock || book.stock});
    await admin.close();
  }
  await link('Xem đơn hàng');
  await buyer.getByRole('heading',{name:'Chi tiết đơn hàng'}).waitFor();
  const orderUrl = buyer.url();
  assert.match(await buyer.locator('main').innerText(), /2 ×/);
  await addresses();
  await card('Ngõ 12 '+mark).getByRole('button',{name:'Sửa'}).click();
  await field('Địa chỉ chi tiết').fill('Địa chỉ sau khi mua '+mark);
  await click('Lưu địa chỉ');
  await card('Địa chỉ sau khi mua '+mark).waitFor();
  await card(rural).getByRole('button',{name:'Xóa'}).click();
  await buyer.getByText(rural,{exact:false}).waitFor({state:'detached'});
  await card('Địa chỉ sau khi mua '+mark).getByRole('button',{name:'Xóa'}).click();
  await card('Địa chỉ sau khi mua '+mark).waitFor({state:'detached'});
  await buyer.locator('.account-sidebar').getByRole('link',{name:'Đơn hàng của tôi'}).click();
  await buyer.locator('.purchase-card a[href="'+new URL(orderUrl).pathname+'"]').click();
  await buyer.getByText(new RegExp('Ngõ 12 '+mark)).waitFor();
  assert.doesNotMatch(await buyer.locator('main').innerText(), /Địa chỉ sau khi mua/);
  console.log('PASS Chromium · JWT, hồ sơ, hai địa chỉ, tìm không dấu, đổi tỉnh, địa chỉ thôn, giỏ mobile và reload, COD, retry, bản chụp đơn.');
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const browser = await chromium.launch();
  try { await checkoutFlow(await browser.newPage({locale:'vi-VN'}), 'http://127.0.0.1:5173'); }
  finally { await browser.close(); }
}
