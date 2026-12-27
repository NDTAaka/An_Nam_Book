import { db } from '../prisma/store.js';
import { digest, fail, string, number } from './security.js';
import { transition } from './commerce.js';
import { gateway, methods, reference } from './gateways.js';
import { audit, period, search, paging, invalidate } from './operations.js';
import { lifecycle } from './events.js';

const ip = (req) => req.ip?.replace(/^::ffff:/, '') || '127.0.0.1';
const pending = ['pending', 'processing'];
const open = ['unpaid', 'failed', ...pending];
async function locked(tx, orderId) {
  await tx.$queryRaw`SELECT id FROM "Order" WHERE id=${orderId} FOR UPDATE`;
  return tx.payment.findUniqueOrThrow({
    where: { orderId },
    include: { order: true, attempts: { orderBy: { createdAt: 'desc' } } },
  });
}
async function change(tx, p, payment, note) {
  if (p.status === payment) return;
  await tx.order.update({
    where: { id: p.orderId },
    data: {
      payment,
      revision: { increment: 1 },
      history: { create: { payment, status: p.order.status, actor: p.method, note } },
    },
  });
}
export async function expire() {
  const rows = await db.payment.findMany({
    where: { expiresAt: { lte: new Date() }, status: { in: open }, order: { status: 'pending' } },
    select: { orderId: true },
    take: 100,
  });
  for (const row of rows)
    await transition(
      {
        params: { id: row.orderId },
        expiry: true,
        body: { reason: 'Hết hạn giữ hàng' },
        user: { id: 'timer', name: 'Hệ thống' },
      },
      'cancelled',
      true,
    );
  if (rows.length) await invalidate(true);
}
async function start(req, res) {
  const { p, a } = await db.$transaction(async (tx) => {
    const p = await locked(tx, req.params.id);
    if (p.order.userId !== req.user.id) fail(404, 'Không tìm thấy đơn.');
    if (
      p.method === 'COD' ||
      p.expiresAt <= new Date() ||
      !open.includes(p.status) ||
      p.order.status !== 'pending'
    )
      fail(409, 'Đơn không thể thanh toán.');
    if (pending.includes(p.status)) fail(409, 'Có giao dịch đang chờ. Vui lòng kiểm tra kết quả.');
    gateway(p.method);
    const a = await tx.paymentAttempt.create({
      data: { id: reference(), paymentId: p.id, status: 'pending' },
    });
    await change(tx, p, 'pending', 'Tạo yêu cầu thanh toán');
    await lifecycle(tx, p.order, 'payment_started', a.id);
    return { p, a };
  });
  try {
    const url = await gateway(p.method).create(a, p, ip(req));
    res.json({ id: a.id, url });
  } catch {
    await db.$transaction(async (tx) => {
      const current = await locked(tx, p.orderId);
      if (current.status === 'pending' && current.attempts[0]?.id === a.id)
        await change(tx, current, 'processing', 'Chưa nhận được phản hồi từ cổng');
    });
    fail(503, 'Chưa nhận liên kết. Kiểm tra lại trạng thái trước khi thử tiếp.');
  }
}
export async function settle(method, result, source = 'ipn') {
  const { id, state, amount, ref } = result;
  if (!id || !['paid', 'processing', 'failed'].includes(state) || (state === 'paid' && !ref))
    fail(400, 'Kết quả không hợp lệ.');
  const a = await db.paymentAttempt.findUniqueOrThrow({ where: { id }, include: { payment: true } });
  if (method !== a.payment.method) fail(400, 'Sai phương thức.');
  const outcome = await db.$transaction(async (tx) => {
    const p = await locked(tx, a.payment.orderId);
    const attempt = p.attempts.find((v) => v.id === id);
    const key = digest([source, id, ref, state, amount].join('|'));
    const valid = amount === p.amount;
    const log = await tx.paymentCallbackLog.createMany({
      data: [{ id: key, attemptId: id, result: valid ? source + ' · ' + state : 'Sai số tiền' }],
      skipDuplicates: true,
    });
    if (!valid) return 'amount';
    if (!log.count || attempt.status === 'paid' || attempt.status === 'review') return 'duplicate';
    if (
      state !== 'paid' &&
      (attempt.status === 'failed' || !open.includes(p.status) || id !== p.attempts[0].id)
    )
      return 'ignored';
    const late =
      state === 'paid' &&
      (!open.includes(p.status) || p.order.status !== 'pending' || p.expiresAt <= new Date());
    await tx.paymentAttempt.update({
      where: { id },
      data: { status: late ? 'review' : state, providerRef: ref || null },
    });
    if (state === 'paid') {
      await tx.paymentTransaction.create({
        data: {
          id: method + ':' + ref,
          paymentId: p.id,
          attemptId: id,
          providerRef: ref,
          kind: late ? 'review' : 'capture',
          amount,
        },
      });
      if (late) {
        await tx.paymentStatusHistory.create({
          data: { paymentId: p.id, status: 'review', note: 'Thu tiền muộn hoặc trùng. Cần đối soát ' + id },
        });
        return 'review';
      }
    }
    await change(tx, p, state, source === 'ipn' ? 'Cổng xác nhận' : 'Đối soát giao dịch');
    if (state !== 'processing')
      await lifecycle(tx, p.order, state === 'paid' ? 'payment_success' : 'payment_failed', id);
    return state;
  });
  await invalidate(true);
  return outcome;
}
export function installCallbacks(api) {
  api.get('/payments/return/:method', async (req, res) => {
    const id = req.params.method === 'VNPAY' ? req.query.vnp_TxnRef : req.query.orderId;
    const a = await db.paymentAttempt.findUnique({
      where: { id: string(id, 'giao dịch') },
      include: { payment: true },
    });
    res.redirect(a ? '/giao-dich/' + encodeURIComponent(a.payment.orderId) : '/don');
  });
  async function ipn(req, res) {
    const vn = req.method === 'GET',
      method = vn ? 'VNPAY' : 'MOMO';
    try {
      const result = gateway(method).callback(vn ? req.query : req.body);
      const status = await settle(method, result);
      if (vn)
        return res.json({
          RspCode: status === 'amount' ? '04' : status === 'duplicate' ? '02' : '00',
          Message: status,
        });
      return res.sendStatus(status === 'amount' ? 400 : 204);
    } catch (e) {
      if (vn)
        return res.json({
          RspCode: e.status === 400 ? '97' : e.code === 'P2025' ? '01' : '99',
          Message: 'Unconfirmed',
        });
      return res.sendStatus(e.status === 400 ? 400 : 503);
    }
  }
  api.get('/payments/ipn/VNPAY', ipn);
  api.post('/payments/ipn/MOMO', ipn);
}
async function query(req, res, admin) {
  const p = await db.payment.findUniqueOrThrow({
    where: { orderId: req.params.id },
    include: { order: true, attempts: { orderBy: { createdAt: 'desc' } } },
  });
  if (!admin && p.order.userId !== req.user.id) fail(404, 'Không tìm thấy đơn.');
  const a = admin && req.body.attemptId ? p.attempts.find((v) => v.id === req.body.attemptId) : p.attempts[0];
  if (!a) fail(409, 'Chưa có giao dịch trực tuyến.');
  const result = await gateway(p.method).query(a, ip(req));
  if (result.id !== a.id) fail(409, 'Sai mã giao dịch.');
  const status = await settle(p.method, result, 'query');
  if (status === 'amount') fail(409, 'Số tiền không khớp.');
  if (admin) await audit(db, req.user, 'Đối soát', a.id);
  res.json({ status });
}
async function refund(req, res) {
  const { p, a, r } = await db.$transaction(async (tx) => {
    const p = await locked(tx, req.params.id);
    const a = p.attempts.find((v) => v.status === 'paid');
    if (!a || !['refund_pending', 'partially_refunded'].includes(p.status))
      fail(409, 'Cần xác nhận hủy hoặc trả hàng trước.');
    if (p.refunded !== req.body.expectedRefunded) fail(409, 'Số tiền đã thay đổi, hãy tải lại.');
    const amount = number(req.body.amount, 1, p.amount - p.refunded, 'tiền hoàn');
    gateway(p.method);
    if (await tx.refund.count({ where: { paymentId: p.id, status: 'pending' } }))
      fail(409, 'Đã có yêu cầu đang chờ đối soát.');
    const r = await tx.refund.create({
      data: {
        id: reference(),
        paymentId: p.id,
        amount,
        status: 'pending',
        reason: string(req.body.reason, 'lý do', 300),
      },
    });
    await audit(tx, req.user, 'Yêu cầu hoàn tiền', r.id);
    return { p, a, r };
  });
  const result = await gateway(p.method)
    .refund(a, ip(req), { ...r, full: r.amount === p.amount })
    .catch(() => null);
  if (!result?.ok) fail(409, 'Yêu cầu đang chờ đối soát. Không gửi lặp.');
  await db.$transaction(async (tx) => {
    const current = await locked(tx, p.orderId);
    await tx.refund.update({ where: { id: r.id }, data: { status: 'refunded' } });
    await tx.paymentTransaction.create({
      data: {
        id: r.id,
        kind: 'refund',
        amount: r.amount,
        providerRef: String(result.ref),
        paymentId: p.id,
        attemptId: a.id,
      },
    });
    await tx.payment.update({ where: { id: p.id }, data: { refunded: { increment: r.amount } } });
    await change(
      tx,
      current,
      current.refunded + r.amount === p.amount ? 'refunded' : 'partially_refunded',
      'Cổng xác nhận hoàn tiền',
    );
    await lifecycle(tx, p.order, 'refund', r.id);
  });
  res.json({ ok: true });
}
export function installPayments(api, customer) {
  api.get('/payment-methods', (_req, res) => res.json(methods()));
  api.post('/payments/:id/start', customer, start);
  api.post('/payments/:id/query', customer, (req, res) => query(req, res, false));
  api.post('/admin/payments/:id/query', (req, res) => query(req, res, true));
  api.post('/admin/payments/:id/refund', refund);
  api.get('/admin/payments/:id', async (req, res) =>
    res.json(
      await db.payment.findUniqueOrThrow({
        where: { orderId: req.params.id },
        include: {
          attempts: { include: { callbacks: true } },
          history: { orderBy: { at: 'asc' } },
          transactions: true,
          refunds: true,
        },
      }),
    ),
  );
  api.get('/admin/payments', async (req, res) => {
    const q = req.query,
      where = { createdAt: period(q) };
    if (q.status) where.status = string(q.status, 'trạng thái');
    if (q.q)
      where.OR = [
        search(q, ['id']),
        { order: search(q, ['code', 'recipient']) },
        { order: { user: search(q, ['name']) } },
        { attempts: { some: search(q, ['id', 'providerRef']) } },
      ];
    if (q.review === '1')
      where.AND = [
        { OR: [{ attempts: { some: { status: 'review' } } }, { refunds: { some: { status: 'pending' } } }] },
      ];
    const [rows, groups] = await Promise.all([
      db.payment.findMany({
        where,
        ...paging(q),
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        include: {
          order: { select: { code: true, user: { select: { name: true } } } },
          attempts: { orderBy: { createdAt: 'desc' } },
        },
      }),
      db.payment.groupBy({
        by: ['method', 'status'],
        where,
        _count: true,
        _sum: { amount: true, refunded: true },
      }),
    ]);
    res.json({ rows, groups, total: groups.reduce((s, r) => s + r._count, 0) });
  });
}
