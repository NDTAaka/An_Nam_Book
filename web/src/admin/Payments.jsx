import React, { useState, useEffect } from 'react';
import { api, useLoad, money, date, payment } from '../ui.jsx';
import { Panel, Range, useRange, Load, Modal, Pager, Table, useTask, workbook } from './Common.jsx';
function Detail({ id, close, refresh }) {
  const url = '/admin/payments/' + id,
    state = useLoad(url),
    task = useTask();
  function act(path, data) {
    task.run(async () => {
      await api(url + path, 'POST', data);
      state.retry();
      refresh();
      return 'Đã cập nhật giao dịch.';
    });
  }
  return (
    <Modal title="Chi tiết thanh toán" close={close}>
      <Load state={state}>
        {(p) => (
          <>
            <p>
              {p.method} · {payment[p.status]} · {money(p.amount)} · Đã hoàn {money(p.refunded)}
            </p>
            <Panel title="Lần thử và đối soát">
              <Table
                heads={['Mã', 'Thời gian', 'Trạng thái', 'Phản hồi', 'Thao tác']}
                rows={p.attempts}
                render={(r) => [
                  r.id,
                  date(r.createdAt),
                  payment[r.status],
                  r.callbacks.map((c) => c.result).join(', '),
                  <button disabled={task.busy} onClick={() => act('/query', { attemptId: r.id })}>
                    Kiểm tra lại
                  </button>,
                ]}
              />
            </Panel>
            <Panel title="Lịch sử">
              <Table
                heads={['Khi', 'Trạng thái', 'Ghi chú']}
                rows={p.history}
                render={(r) => [date(r.at), payment[r.status], r.note]}
              />
            </Panel>
            <Panel title="Dòng tiền">
              <Table
                heads={['Mã', 'Thao tác', 'Số tiền']}
                rows={p.transactions}
                render={(r) => [
                  r.providerRef || r.id,
                  { review: 'Chờ đối soát', capture: 'Thu tiền', refund: 'Hoàn tiền' }[r.kind],
                  money(r.amount),
                ]}
              />
            </Panel>
            {p.refunds.map((r) => (
              <p key={r.id}>
                {r.reason} · {payment[r.status]} · {money(r.amount)}
              </p>
            ))}
            {p.method !== 'COD' &&
              ['refund_pending', 'partially_refunded'].includes(p.status) &&
              !p.refunds.some((r) => r.status === 'pending') && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const f = new FormData(e.target);
                    if (confirm('Xác nhận gửi yêu cầu hoàn trên Sandbox?'))
                      act('/refund', {
                        amount: Number(f.get('amount')),
                        expectedRefunded: p.refunded,
                        reason: f.get('reason'),
                      });
                  }}
                >
                  <label>
                    Số tiền hoàn
                    <input
                      required
                      type="number"
                      min="1"
                      max={p.amount - p.refunded}
                      defaultValue={p.amount - p.refunded}
                      name="amount"
                    />
                  </label>
                  <label>
                    Lý do
                    <input required name="reason" />
                  </label>
                  <button disabled={task.busy}>Hoàn tiền thử nghiệm</button>
                </form>
              )}
            {task.toast}
          </>
        )}
      </Load>
    </Modal>
  );
}
const heads = [
  'Mã giao dịch',
  'Đơn hàng',
  'Khách hàng',
  'Phương thức',
  'Số tiền',
  'Trạng thái',
  'Tạo lúc',
  'Thanh toán lúc',
];
const cells = (p) => [
  p.attempts[0]?.id || p.id,
  p.order.code,
  p.order.user.name,
  p.method,
  p.amount,
  payment[p.status],
  date(p.createdAt),
  p.paidAt ? date(p.paidAt) : '—',
];
export default function Payments() {
  const [range, set] = useRange(),
    [page, go] = useState(1),
    [q, search] = useState(''),
    [id, open] = useState('');
  function update(next) {
    set(next);
    go(1);
  }
  useEffect(() => {
    const t = setTimeout(() => {
      set((r) => ({ ...r, q }));
      go(1);
    }, 300);
    return () => clearTimeout(t);
  }, [q]);
  const url = '/admin/payments?',
    state = useLoad(url + new URLSearchParams({ ...range, page })),
    task = useTask();
  return (
    <>
      <Range range={range} set={update} />
      <div className="tools">
        <input
          type="search"
          value={q}
          onChange={(e) => search(e.target.value)}
          placeholder="Tìm mã giao dịch, đơn…"
        />
        <select
          aria-label="Trạng thái thanh toán"
          onChange={(e) => update({ ...range, status: e.target.value })}
        >
          <option value="">Tất cả</option>
          {Object.entries(payment)
            .filter(([v]) => v !== 'review')
            .map(([v, n]) => (
              <option key={v} value={v}>
                {n}
              </option>
            ))}
        </select>
        <label>
          <input
            type="checkbox"
            onChange={(e) => update({ ...range, review: e.target.checked ? '1' : '' })}
          />{' '}
          Cần đối soát
        </label>
        <button
          disabled={task.busy}
          onClick={() =>
            task.run(async () => {
              const rows = [heads];
              for (let i = 1; ; i++) {
                const r = await api(url + new URLSearchParams({ ...range, page: i, size: 100 }));
                rows.push(...r.rows.map(cells));
                if (!r.rows.length || i * 100 >= r.total) break;
              }
              await workbook('Thanh toán', { 'Giao dịch': rows });
              return 'Đã xuất Excel.';
            })
          }
        >
          Xuất Excel
        </button>
        {task.toast}
      </div>
      <Load state={state}>
        {(r) => {
          const paid = r.groups.filter((v) =>
            ['paid', 'refund_pending', 'partially_refunded', 'refunded'].includes(v.status),
          );
          const sum = (rows, k) => rows.reduce((s, v) => s + (k ? v._sum[k] : v._count), 0);
          const metrics = {
            'Đã thu': money(sum(paid, 'amount')),
            'Giao dịch': r.total,
            'Tỷ lệ thu tiền': r.total ? ((sum(paid) * 100) / r.total).toFixed(1) + '%' : '—',
            'Thất bại': sum(r.groups.filter((v) => v.status === 'failed')),
            'Chờ thu': sum(r.groups.filter((v) => ['pending', 'processing', 'unpaid'].includes(v.status))),
            'Đã hoàn': money(sum(r.groups, 'refunded')),
          };
          return (
            <>
              <div className="metrics">
                {Object.entries(metrics).map(([k, v]) => (
                  <div className="metric card" key={k}>
                    {k}
                    <strong>{v}</strong>
                  </div>
                ))}
              </div>
              <Panel title="Thực thu theo phương thức">
                <p>
                  {[...new Set(r.groups.map((v) => v.method))]
                    .map((m) => {
                      const rows = paid.filter((v) => v.method === m);
                      return m + ' · ' + money(sum(rows, 'amount') - sum(rows, 'refunded'));
                    })
                    .join('　')}
                </p>
                <small>
                  Tính theo đơn tạo trong kỳ, gồm phí giao hàng và trừ tiền đã hoàn. Mỗi đơn có thể có nhiều
                  lần thử.
                </small>
              </Panel>
              <Panel title="Sổ giao dịch">
                <Table
                  heads={[...heads, '']}
                  rows={r.rows}
                  render={(p) => {
                    const c = cells(p);
                    c[4] = money(p.amount);
                    return [...c, <button onClick={() => open(p.orderId)}>Chi tiết</button>];
                  }}
                />
                <Pager page={page} total={r.total} set={go} />
              </Panel>
            </>
          );
        }}
      </Load>
      {id && <Detail id={id} close={() => open('')} refresh={state.retry} />}
    </>
  );
}
