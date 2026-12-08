import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomBytes, randomUUID } from 'node:crypto';
import { client } from './http-client.mjs';

assert.equal(process.env.AUTH_TEST, 'isolated');
assert.equal(process.env.SMTP_HOST, 'mailbox');
process.env.JWT_SECRET = randomBytes(32).toString('hex');
process.env.OTP_SECRET = randomBytes(32).toString('hex');
const { app } = await import('../api/src/app.js');
const { db } = await import('../api/prisma/store.js');
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const base = 'http://127.0.0.1:' + server.address().port + '/api';
const browser = client(base), other = client(base);
const email = randomUUID() + '@example.test';
const password = randomBytes(20).toString('hex');
const send = purpose => browser('/auth/' + purpose + '/otp', 'POST', { email });
const verify = (purpose, code) => browser('/auth/' + purpose + '/verify', 'POST', { email, code });
const login = (who, pw) => who('/login', 'POST', { email, password: pw });
const change = (purpose, data) => db.emailChallenge.update({ where: { email_purpose: { email, purpose } }, data });
async function delivered(purpose) {
  const latest = async () => {
    const response = await fetch('http://mailbox:8025/api/v1/message/latest');
    return response.ok ? response.json() : {};
  };
  const previous = await latest();
  const reply = await send(purpose);
  assert.equal(reply.status, 200);
  if (purpose === 'reset') assert.equal(reply.data.message, 'Nếu email đã đăng ký, bạn sẽ nhận được mã xác minh');
  let message;
  for (let tries = 0; tries < 60; tries++) {
    message = await latest();
    if (message.ID && message.ID !== previous.ID) break;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.ok(message.ID && message.ID !== previous.ID, 'Chưa nhận được thư mới.');
  assert.equal(message.From.Address, 'owner@example.test');
  assert.equal(message.From.Name, 'An Nam Sách');
  assert.equal(message.To[0].Address, email);
  assert.match(message.Subject, purpose === 'register' ? /đăng ký/i : /đặt lại/i);
  assert.ok(message.Text.includes('5 phút'));
  const code = message.Text.match(/\b\d{6}\b/)?.[0];
  assert.ok(code);
  return code;
}
try {
  assert.equal((await fetch(base + '/logout', { method: 'POST' })).status, 403);
  assert.equal((await browser('/register', 'POST', { email, name: 'Bạn đọc', password })).status, 400);
  const initial = await delivered('register');
  assert.equal((await login(browser, password)).status, 401);
  assert.equal((await send('register')).status, 429);
  await change('register', { expiresAt: new Date(Date.now()-1000), sentAt: new Date(Date.now()-61000) });
  assert.equal((await verify('register', initial)).status, 400);
  const limited = await delivered('register');
  const wrong = limited === '000000' ? '000001' : '000000';
  for (let i = 0; i < 5; i++) assert.equal((await verify('register', wrong)).status, 400);
  assert.equal((await verify('register', limited)).status, 400);
  await change('register', { sentAt: new Date(Date.now()-61000) });
  const code = await delivered('register');
  assert.equal((await verify('reset', code)).status, 400);
  const replies = await Promise.all([verify('register', code), verify('register', code)]);
  assert.deepEqual(replies.map(r=>r.status).sort(), [200,400]);
  const ticket = replies.find(r=>r.status === 200).data.ticket;
  const fields = { email, password, ticket, name: 'Bạn đọc', role: 'admin', phone:'+84900000000', birthDate:'2000-02-29', gender:'',
    delivery:{recipient:'Bạn đọc',phone:'0900000000',provinceCode:'01',wardCode:'00004',detail:'Ngõ 12'} };
  assert.equal((await browser('/reset-password','POST',fields)).status, 400);
  assert.equal((await browser('/register','POST',{...fields,birthDate:'2001-02-29'})).status,400);
  assert.equal((await browser('/register','POST',fields)).status, 200);
  assert.equal((await browser('/register','POST',fields)).status, 400);
  assert.equal((await login(browser,password)).data.role, 'customer');
  assert.equal((await login(other,password)).status, 200);
  assert.equal((await browser('/admin/products')).status, 403);
  assert.equal((await browser('/session')).data.user.email, email);
  const profile = await browser('/profile','PATCH',{ name:'Bạn đọc OTP', phone:'0900000000', email:'changed@example.test' });
  assert.equal(profile.status,200);
  assert.equal(profile.data.email,email);
  assert.equal(profile.data.emailVerified,true);
  const secondUser = await db.user.create({ data: { email: randomUUID()+'@example.test', name: 'Bạn đọc khác', passwordHash: 'fixture' } });
  const order = await db.order.create({ data: { userId: secondUser.id, requestId: randomUUID(), recipient: 'Bạn đọc khác', phone: '0', address: 'Test', total: 0 } });
  assert.equal((await browser('/orders/'+order.id)).status,404);
  assert.deepEqual((await browser('/orders')).data, []);
  const firstReset = await delivered('reset');
  const unknown = await browser('/auth/reset/otp','POST',{email:randomUUID()+'@example.test'});
  assert.deepEqual(unknown, { status: 200, data: { message: 'Nếu email đã đăng ký, bạn sẽ nhận được mã xác minh', retryAfter:60 } });
  await change('reset', { sentAt: new Date(Date.now()-61000) });
  const reset = await delivered('reset');
  if (firstReset !== reset) assert.equal((await verify('reset',firstReset)).status, 400);
  const proof = await verify('reset',reset);
  assert.equal(proof.status,200);
  const newPassword = randomBytes(20).toString('hex');
  assert.equal((await browser('/reset-password','POST',{email,password:newPassword,ticket:proof.data.ticket})).status,200);
  assert.equal((await verify('reset',reset)).status,400);
  for (const who of [browser, other]) assert.equal((await who('/orders')).status,401);
  assert.equal((await login(browser,password)).status,401);
  assert.equal((await login(browser,newPassword)).status,200);
  assert.equal((await login(other,newPassword)).status,200);
  const replacement = randomBytes(20).toString('hex');
  const passwords = {currentPassword:newPassword,password:replacement,confirmation:replacement};
  assert.equal((await browser('/profile/password','POST',{...passwords,confirmation:'khác'})).status,400);
  assert.equal((await browser('/profile/password','POST',passwords)).status,200);
  assert.equal((await other('/orders')).status,401);
  assert.equal((await login(browser,replacement)).status,200);
  assert.equal((await browser('/logout','POST')).status,200);
  const user = await db.user.findUnique({ where: { email } });
  assert.equal(await db.loginSession.count({ where: { userId: user.id } }),0);
  // Simulate unavailable SMTP. Reset must report the same outage for either address.
  process.env.SMTP_PORT = '1';
  const outage = await browser('/auth/reset/otp','POST',{email:randomUUID()+'@example.test'});
  assert.equal(outage.status,503);
  assert.match(outage.data.error,/Gửi thư thất bại/);
  assert.equal((await browser('/auth/register/otp','POST',{email:randomUUID()+'@example.test'})).status,503);
  console.log('PASS · SMTP STARTTLS, registration, reset, expiry, replay, purpose, resend, attempts, roles, CSRF, session revocation.');
} finally {
  await new Promise(resolve => server.close(resolve));
  await db.$disconnect();
}
