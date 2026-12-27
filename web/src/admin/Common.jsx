import React, { useState, useEffect, useRef } from 'react';
import { date, money, statuses, Result } from '../ui.jsx';
import { X } from 'lucide-react';
import { payment } from '../ui.jsx';
export { payment };
export const roles = {
  super_admin: 'Quản trị toàn hệ thống',
  admin: 'Quản trị kinh doanh',
  staff: 'Nhân viên',
};
export const day = (ms) => new Date(ms + 25200000).toISOString().slice(0, 10);
export function Badge({ value }) {
  return <span className={'tag ' + value}>{statuses[value] || payment[value] || value}</span>;
}
export function OrderLink({ order }) {
  return <a href={'/admin/orders/' + order.id}>{order.code || order.id}</a>;
}
export function Panel({ title, children }) {
  return (
    <section className="card">
      <h2>{title}</h2>
      {children}
    </section>
  );
}
export function Load({ state, children }) {
  return state.error || state.data !== undefined ? (
    <Result state={state} empty={null}>
      {children}
    </Result>
  ) : (
    <div className="loading" role="status">
      Đang tải…
    </div>
  );
}
export function Table({ heads, rows, render }) {
  if (!rows?.length) return <p className="quiet">Chưa có dữ liệu.</p>;
  return (
    <div className="scroll" tabIndex={0}>
      <table className={heads.length > 5 ? 'wide-table' : undefined}>
        <thead>
          <tr>
            {heads.map((h, i) => (
              <th key={i}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={row.id || i}>
              {render(row, i).map((v, j) => (
                <td key={j} data-label={typeof heads[j] === 'string' ? heads[j] : 'Chọn'}>{v ?? '—'}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
export function Pager({ total, page, set, size=15 }) {
  return (
    <div className="tools pager">
      <small>{total} kết quả</small>
      <button disabled={page <= 1} onClick={() => set(page - 1)}>
        Trước
      </button>
      <span>
        {page} / {Math.max(1, Math.ceil(total / size))}
      </span>
      <button disabled={page * size >= total} onClick={() => set(page + 1)}>
        Sau
      </button>
    </div>
  );
}
export function Modal({ title, close, children }) {
  const ref = useRef();
  useEffect(() => {
    ref.current.showModal();
  }, []);
  return (
    <dialog ref={ref} onCancel={close} aria-label={title}>
      <div className="tools">
        <h2>{title}</h2>
        <button type="button" className="plain" aria-label="Đóng" onClick={close}>
          <X />
        </button>
      </div>
      {children}
    </dialog>
  );
}
export function Range({ range, set, group = false }) {
  const today = day(Date.now());
  function preset(key) {
    if (!key) return set({...range,preset:''});
    let from = day(Date.now() - (Number(key) || 1) * 86400000 + 86400000);
    if (key === 'month') from = today.slice(0, 7) + '-01';
    if (key === 'year') from = today.slice(0, 4) + '-01-01';
    set({ ...range, from, to: today, preset: key });
  }
  return (
    <div className="tools filters">
      <select aria-label="Kỳ thống kê" value={range.preset} onChange={(e) => preset(e.target.value)}>
        <option value="1">Hôm nay</option>
        <option value="7">7 ngày qua</option>
        <option value="30">30 ngày qua</option>
        <option value="90">90 ngày qua</option>
        <option value="month">Tháng này</option>
        <option value="year">Năm nay</option>
        <option value="">Tùy chọn</option>
      </select>
      {['from', 'to'].map((k) => (
        <label key={k}>
          {k === 'from' ? 'Từ' : 'Đến'}
          <input
            type="date"
            value={range[k]}
            onChange={(e) => set({ ...range, [k]: e.target.value, preset: '' })}
          />
        </label>
      ))}
      {group && (
        <select
          aria-label="Gộp theo"
          value={range.unit}
          onChange={(e) => set({ ...range, unit: e.target.value })}
        >
          {Object.entries({ day: 'Ngày', week: 'Tuần', month: 'Tháng', year: 'Năm' }).map(([k, v]) => (
            <option key={k} value={k}>
              Theo {v}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}
export function useRange() {
  return useState(() => ({
    from: day(Date.now() - 29 * 86400000),
    to: day(Date.now()),
    unit: 'day',
    preset: '30',
  }));
}
export function useTask() {
  const [notice, setNotice] = useState(null),
    [busy, setBusy] = useState(false),
    lock = useRef(false);
  useEffect(() => {
    if (notice) {
      const timer = setTimeout(() => setNotice(null), 5000);
      return () => clearTimeout(timer);
    }
  }, [notice]);
  async function run(task) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      setNotice({ text: (await task()) || 'Đã lưu thay đổi.' });
    } catch (e) {
      setNotice({ error: true, text: e.message });
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return {
    busy,
    run,
    success: () => setNotice({ text: 'Đã lưu thay đổi.' }),
    toast: notice && (
      <div className={'toast ' + (notice.error ? 'bad' : '')} role="alert">
        {notice.text}
      </div>
    ),
  };
}
export async function workbook(title, sheets) {
  const { default: Excel } = await import('exceljs');
  const file = new Excel.Workbook();
  for (const [name, rows] of Object.entries(sheets)) {
    const sheet = file.addWorksheet(name);
    sheet.addRows(rows);
    sheet.columns.forEach((c) => {
      c.width = 24;
    });
    sheet.getRow(1).font = { bold: true };
  }
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([await file.xlsx.writeBuffer()]));
  link.download = title + '.xlsx';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 3000);
}
export function OrdersTable({ rows, short }) {
  return (
    <Table
      heads={[
        'Mã đơn',
        'Ngày đặt',
        'Khách hàng',
        ...(short ? [] : ['Điện thoại', 'Số cuốn', 'Hình thức', 'Thanh toán']),
        'Tổng tiền',
        'Trạng thái',
        '',
      ]}
      rows={rows}
      render={(o) => [
        <OrderLink order={o} />,
        date(o.createdAt),
        o.user.name,
        ...(short
          ? []
          : [o.phone, o.items.reduce((n, i) => n + i.quantity, 0), o.method, <Badge value={o.payment} />]),
        money(o.total),
        <Badge value={o.status} />,
        <a href={'/admin/orders/' + o.id}>Chi tiết</a>,
      ]}
    />
  );
}
