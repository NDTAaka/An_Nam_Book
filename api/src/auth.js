import { randomBytes, randomInt, randomUUID, createHmac, timingSafeEqual } from 'node:crypto';
import jwt from 'jsonwebtoken';
import nodemailer from 'nodemailer';
import { db } from '../prisma/store.js';
import { addAddress, destination, profileData } from './addresses.js';
import { digest, fail, hashPassword, matches, publicUser, string } from './security.js';

const minute = 60000;
function rateLimit(expiresAt) {
  const retryAfter = Math.max(1, Math.ceil((expiresAt - Date.now()) / 1000));
  throw Object.assign(Error('Đã đạt giới hạn yêu cầu. Vui lòng thử lại sau ' + retryAfter + ' giây.'), { status: 429, retryAfter });
}
const issuer = 'an-nam-sach';
const audience = 'an-nam-sach-web';
function secret(name) {
  const key = process.env[name];
  if (!key || Buffer.byteLength(key) < 32) throw new Error(name + ' cần ít nhất 32 byte.');
  return key;
}
const jwtKey = secret('JWT_SECRET');
const otpKey = secret('OTP_SECRET');
if (jwtKey === otpKey) throw new Error('Hai khóa xác thực phải khác nhau.');
const generic = 'Nếu email đã đăng ký, bạn sẽ nhận được mã xác minh';
const challengeKey = (email, purpose) => ({ email_purpose: { email, purpose } });
const lockEmail = (tx, email) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${email}, 0))`;
const mac = (email, purpose, code) => createHmac('sha256', otpKey)
  .update(JSON.stringify([email, purpose, code])).digest('hex');

function address(body) {
  const email = string(body.email, 'email', 254).toLowerCase();
  if (!/^[a-z0-9.!#$%&'*+/=?^_\x60{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(email)) fail(400, 'Email không hợp lệ.');
  return email;
}
function cookies(req) {
  return { httpOnly: true, sameSite: 'lax', path: '/', secure: req.secure || process.env.COOKIE_SECURE === 'true' };
}
export async function sessionUser(token) {
  let claims;
  try { claims = jwt.verify(token, jwtKey, { algorithms: ['HS256'], issuer, audience, maxAge: '15m' }); }
  catch { return null; }
  if (!Number.isInteger(claims.exp) || typeof claims.sub !== 'string') return null;
  const session = await db.loginSession.findUnique({ where: { tokenHash: digest(token) }, include: { user: true } });
  return session?.userId === claims.sub && !session.user.locked && session.expiresAt > new Date() ? session.user : null;
}

// A fixed window per key, shared by all API processes. Commit before reporting a limit.
async function quota(action, email, ip, emailLimit, ipLimit) {
  const now = new Date();
  const keys = [[action + ':ip:' + digest(ip), ipLimit], [action + ':email:' + digest(email), emailLimit]];
  const limitedUntil = await db.$transaction(async tx => {
    for (const [key, limit] of keys) {
      const [row] = await tx.$queryRaw`INSERT INTO "AuthQuota" ("key","count","expiresAt")
        VALUES (${key}, 1, ${new Date(+now + 60 * minute)})
        ON CONFLICT ("key") DO UPDATE SET
          "count" = CASE WHEN "AuthQuota"."expiresAt" <= ${now} THEN 1 ELSE LEAST("AuthQuota"."count" + 1, ${limit+1}::int) END,
          "expiresAt" = CASE WHEN "AuthQuota"."expiresAt" <= ${now} THEN EXCLUDED."expiresAt" ELSE "AuthQuota"."expiresAt" END
        RETURNING "count","expiresAt"`;
      if (row.count > limit) return row.expiresAt;
    }
    return null;
  });
  if (limitedUntil) rateLimit(limitedUntil);
}

function mailTransport() {
  const { SMTP_HOST: host, SMTP_PORT, SMTP_USER: user, SMTP_PASS: pass, MAIL_FROM } = process.env;
  if (!host || !MAIL_FROM || (!!user !== !!pass)) throw new Error('SMTP chưa cấu hình.');
  const port = Number(SMTP_PORT || 587);
  return nodemailer.createTransport({ host, port, secure: port === 465, requireTLS: true,
    tls: { minVersion: 'TLSv1.2' }, auth: user ? { user, pass } : undefined,
    connectionTimeout: 6000, greetingTimeout: 6000, socketTimeout: 8000 });
}
async function sendCode(transport, email, purpose, code) {
  const register = purpose === 'register';
  const subject = register ? 'Xác minh email đăng ký An Nam Sách' : 'Đặt lại mật khẩu An Nam Sách';
  const intro = register ? 'Cảm ơn bạn đã đăng ký tài khoản.' : 'Chúng tôi đã nhận được yêu cầu đặt lại mật khẩu của bạn.';
  await transport.sendMail({ from: { name: 'An Nam Sách', address: process.env.MAIL_FROM }, to: { address: email, name: '' },
    subject, text: intro + '\n\nMã xác minh của bạn là ' + code + '. Mã có hiệu lực 5 phút và chỉ dùng một lần.' });
}

export function installAuth(api) {
  api.post('/auth/:purpose/otp', async (req, res) => {
    const email = address(req.body), { purpose } = req.params;
    if (!['register', 'reset'].includes(purpose)) fail(404, 'Mục đích không hợp lệ.');
    await quota('send', email, req.ip, 8, 60);
    const code = randomInt(1000000).toString().padStart(6, '0');
    const codeMac = mac(email, purpose, code);
    const where = challengeKey(email, purpose);
    const shouldSend = await db.$transaction(async tx => {
      await lockEmail(tx, email);
      const now = new Date();
      const old = await tx.emailChallenge.findUnique({ where });
      if (old && +now - old.sentAt < minute) rateLimit(+old.sentAt + minute);
      const user = await tx.user.findUnique({ where: { email }, select: { id: true } });
      if (purpose === 'register' && user) fail(409, 'Email đã được đăng ký.');
      const eligible = purpose === 'register' || !!user;
      const data = { codeMac: eligible ? codeMac : null, ticketHash: null, sentAt: now,
        expiresAt: new Date(+now + 5 * minute), attempts: 0 };
      await tx.emailChallenge.upsert({ where, create: { email, purpose, ...data }, update: data });
      return eligible;
    });
    const failure = 'Gửi thư thất bại. Vui lòng thử lại sau 60 giây.';
    try {
      const transport = mailTransport();
      if (purpose === 'reset') {
        // Report a service-wide outage uniformly, regardless of account existence.
        await transport.verify();
        res.json({ message: generic, retryAfter: 60 });
      }
      if (shouldSend) await sendCode(transport, email, purpose, code);
      if (purpose === 'register') res.json({ message: 'Đã gửi mã xác minh đến email của bạn.', retryAfter: 60 });
    } catch {
      await db.emailChallenge.updateMany({ where: { email, purpose, codeMac }, data: { codeMac: null } });
      if (!res.headersSent) res.status(503).json({ error: purpose === 'reset' ? generic + '. ' + failure : failure, retryAfter: 60 });
      else console.warn('SMTP không chuyển được thư đặt lại mật khẩu.');
    }
  });

  api.post('/auth/:purpose/verify', async (req, res) => {
    const email = address(req.body), { purpose } = req.params;
    if (!['register', 'reset'].includes(purpose)) fail(404, 'Mục đích không hợp lệ.');
    await quota('verify', email, req.ip, 40, 150);
    const code = req.body.code;
    const result = await db.$transaction(async tx => {
      await lockEmail(tx, email);
      const where = challengeKey(email, purpose);
      const row = await tx.emailChallenge.findUnique({ where });
      if (!row || row.expiresAt <= new Date()) return { error: 'Mã đã hết hạn. Vui lòng yêu cầu mã mới.' };
      if (!row.codeMac || row.attempts >= 5) return { error: 'Mã không còn hiệu lực. Vui lòng yêu cầu mã mới.' };
      if (typeof code !== 'string' || !/^\d{6}$/.test(code) ||
          !timingSafeEqual(Buffer.from(row.codeMac), Buffer.from(mac(email, purpose, code)))) {
        await tx.emailChallenge.update({ where, data: { attempts: { increment: 1 } } });
        return { error: row.attempts === 4 ? 'Đã nhập sai 5 lần. Vui lòng yêu cầu mã mới.' : 'Mã xác minh chưa đúng.' };
      }
      const ticket = randomBytes(32).toString('hex');
      await tx.emailChallenge.update({ where, data: { codeMac: null, ticketHash: digest(ticket),
        expiresAt: new Date(Date.now() + 5 * minute) } });
      return { ticket };
    });
    if (result.error) fail(400, result.error);
    res.json(result);
  });

  for (const [path, purpose] of [['/register', 'register'], ['/reset-password', 'reset']]) {
    api.post(path, async (req, res) => {
      const email = address(req.body), password = string(req.body.password, 'mật khẩu', 256);
      if (password.length < 10) fail(400, 'Mật khẩu cần ít nhất 10 ký tự.');
      const ticket = string(req.body.ticket, 'xác minh email', 64);
      await db.$transaction(async tx => {
        await lockEmail(tx, email);
        const used = await tx.emailChallenge.updateMany({ where: { email, purpose, ticketHash: digest(ticket),
          expiresAt: { gt: new Date() } }, data: { ticketHash: null } });
        if (!used.count) fail(400, 'Xác minh đã hết hiệu lực. Vui lòng yêu cầu mã mới.');
        const passwordHash = await hashPassword(password);
        if (purpose === 'register') {
          const profile = profileData(req.body);
          if (!profile.phone) fail(400, 'Cần nhập số điện thoại.');
          const shipping = destination(req.body.delivery);
          const user = await tx.user.create({ data: { email, emailVerified: true, passwordHash, role: 'customer', ...profile } });
          await addAddress(tx, user.id, shipping);
        } else {
          const user = await tx.user.update({ where: { email }, data: { passwordHash, emailVerified: true } });
          await tx.loginSession.deleteMany({ where: { userId: user.id } });
        }
      });
      res.json({ ok: true });
    });
  }
  api.post('/profile/password', async (req, res) => {
    if (!req.user) fail(401, 'Vui lòng đăng nhập.');
    const current = string(req.body.currentPassword, 'mật khẩu hiện tại', 256);
    const next = string(req.body.password, 'mật khẩu mới', 256);
    if (next.length < 10 || next !== req.body.confirmation) fail(400, 'Kiểm tra độ dài và xác nhận mật khẩu mới.');
    await db.$transaction(async tx => {
      await lockEmail(tx, req.user.email);
      const user = await tx.user.findUniqueOrThrow({ where: { id: req.user.id } });
      if (!await matches(current, user.passwordHash)) fail(400, 'Mật khẩu hiện tại chưa đúng.');
      await tx.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(next) } });
      await tx.loginSession.deleteMany({ where: { userId: user.id } });
    });
    res.clearCookie('session', cookies(req)).json({ ok: true });
  });
  api.post('/login', async (req, res) => {
    const email = address(req.body), password = string(req.body.password, 'mật khẩu', 256);
    const result = await db.$transaction(async tx => {
      await lockEmail(tx, email);
      const user = await tx.user.findUnique({ where: { email } });
      if (!user || user.locked || !await matches(password, user.passwordHash)) fail(401, 'Email hoặc mật khẩu chưa đúng.');
      const token = jwt.sign({}, jwtKey, { algorithm: 'HS256', issuer, audience, subject: user.id,
        jwtid: randomUUID(), expiresIn: '15m' });
      if (req.token) await tx.loginSession.deleteMany({ where: { tokenHash: digest(req.token) } });
      await tx.loginSession.create({ data: { userId: user.id, tokenHash: digest(token), expiresAt: new Date(Date.now() + 15 * minute) } });
      return { token, user };
    });
    res.cookie('session', result.token, { ...cookies(req), maxAge: 15 * minute });
    res.cookie('visitor', randomUUID(), { ...cookies(req), maxAge: 30 * 86400000 });
    res.json(publicUser(result.user));
  });
  api.post('/logout', async (req, res) => {
    if (req.token) await db.loginSession.deleteMany({ where: { tokenHash: digest(req.token) } });
    res.clearCookie('session', cookies(req)).clearCookie('visitor', cookies(req)).json({ ok: true });
  });
}
