import { db } from '../prisma/store.js';
import { fail, string, hashPassword } from './security.js';
import { list, period, audit, search, safeUser, oneOf } from './operations.js';
import { transition, withLines } from './commerce.js';
import { flag } from './catalog.js';

const customerSelect = { ...safeUser, _count: { select: { orders: true } } };
export function installManagement(api) {
  api.get('/admin/orders', async (req, res) => {
    const q = req.query,
      where = search(q, ['code', 'id', 'recipient', 'phone', 'tracking']);
    if (where.OR) where.OR.push({ user: { name: { contains: q.q, mode: 'insensitive' } } });
    if (q.status) where.status = string(q.status, 'trạng thái');
    if (q.payment) where.payment = oneOf(q.payment, ['paid', 'unpaid', 'refund_pending', 'refunded']);
    if (q.from || q.to) where.createdAt = period({ from: q.from || '1900-01-01', to: q.to || '2999-12-31' });
    const options = {
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      include: { user: { select: { name: true } }, items: { select: { quantity: true } } },
    };
    res.json(q.page ? await list(db.order, q, options) : await db.order.findMany(options));
  });
  api.get('/admin/orders/:id', async (req, res) =>
    res.json(
      await db.order.findUniqueOrThrow({
        where: { id: req.params.id },
        include: {
          ...withLines,
          user: { select: { name: true, email: true, phone: true } },
          history: { orderBy: { at: 'asc' } },
        },
      }),
    ),
  );
  api.patch('/admin/orders/:id', async (req, res) => res.json(await transition(req, req.body.status, true)));
  api.get('/admin/customers', async (req, res) => {
    const q = req.query,
      where = { role: 'customer', ...search(q, ['name', 'email', 'phone']) };
    if (q.status) where.locked = q.status === 'locked';
    const options = { where, select: customerSelect, orderBy: [{ name: 'asc' }, { id: 'asc' }] };
    if (!q.page) return res.json(await db.user.findMany(options));
    const result = await list(db.user, q, options);
    const orders = await db.order.groupBy({
      by: ['userId'],
      where: { userId: { in: result.rows.map((u) => u.id) }, status: 'completed', payment: 'paid' },
      _sum: { total: true },
      _max: { createdAt: true },
      _count: true,
    });
    const totals = new Map(orders.map((o) => [o.userId, o]));
    for (const u of result.rows) {
      const summary = totals.get(u.id);
      u.spent = summary?._sum.total || 0;
      u.last = summary?._max.createdAt;
      u.segment = !summary
        ? 'Khách mới'
        : Date.now() - u.last > 90 * 86400000
          ? 'Lâu chưa mua'
          : u.spent >= 3000000
            ? 'VIP'
            : summary._count >= 3
              ? 'Thường xuyên'
              : 'Khách mới';
    }
    res.json(result);
  });
  api.get('/admin/customers/:id', async (req, res) => {
    const userId = req.params.id;
    const [customer, orders, events] = await Promise.all([
      db.user.findFirstOrThrow({
        where: { id: userId, role: 'customer' },
        select: { ...safeUser, favorites: { select: { product: { select: { id: true, name: true } } } } },
      }),
      list(db.order, req.query, {
        where: { userId },
        orderBy: { createdAt: 'desc' },
        include: { user: { select: { name: true } } },
      }),
      db.event.groupBy({ where: { userId }, by: ['type'], _count: true }),
    ]);
    res.json({ customer, orders, events });
  });
  api.get('/admin/users', async (req, res) =>
    res.json(
      await list(db.user, req.query, {
        where: { role: { not: 'customer' }, ...search(req.query, ['name', 'email']) },
        select: safeUser,
        orderBy: { email: 'asc' },
      }),
    ),
  );
  api.get('/admin/audit', async (req, res) =>
    res.json(
      await list(db.audit, req.query, {
        where: search(req.query, ['actor', 'action', 'target']),
        orderBy: { at: 'desc' },
      }),
    ),
  );
  const role = (r) => oneOf(r, ['admin', 'super_admin', 'staff']);
  api.post('/admin/users', async (req, res) => {
    const b = req.body,
      email = string(b.email, 'email').toLowerCase(),
      password = string(b.password, 'mật khẩu', 256);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 10)
      fail(400, 'Kiểm tra email và mật khẩu (tối thiểu 10 ký tự).');
    const data = {
      email,
      name: string(b.name, 'họ tên'),
      role: role(b.role),
      passwordHash: await hashPassword(password),
    };
    res.status(201).json(
      await db.$transaction(async (tx) => {
        const u = await tx.user.create({ data, select: safeUser });
        await audit(tx, req.user, 'Tạo tài khoản quản trị', u.id);
        return u;
      }),
    );
  });
  for (const key of ['users', 'customers'])
    api.patch('/admin/' + key + '/:id', async (req, res) => {
      const { id } = req.params;
      if (id === req.user.id) fail(403, 'Bạn không thể thay đổi quyền hoặc khóa chính mình.');
      res.json(
        await db.$transaction(async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(810042)`;
          const account = await tx.user.findFirstOrThrow({
            where: { id, role: key === 'users' ? { not: 'customer' } : 'customer' },
          });
          const actor = await tx.user.findUniqueOrThrow({ where: { id: req.user.id } });
          if (actor.locked || actor.role !== req.user.role) fail(403, 'Quyền đã thay đổi.');
          const data = { locked: flag(req.body.locked), lockReason: string(req.body.reason, 'lý do', 500) };
          if (key === 'users') data.role = role(req.body.role);
          if (
            account.role === 'super_admin' &&
            (data.locked || data.role !== 'super_admin') &&
            !(await tx.user.count({ where: { id: { not: id }, role: 'super_admin', locked: false } }))
          )
            fail(409, 'Phải giữ ít nhất một quản trị toàn hệ thống.');
          const updated = await tx.user.update({ where: { id }, data, select: safeUser });
          await tx.loginSession.deleteMany({ where: { userId: id } });
          await audit(
            tx,
            actor,
            (data.locked ? 'Khóa' : 'Cập nhật') + ' tài khoản',
            id + ' · ' + data.lockReason,
          );
          return updated;
        }),
      );
    });
}
