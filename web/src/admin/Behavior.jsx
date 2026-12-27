import React, { useState } from 'react';
import { money, useLoad } from '../ui.jsx';
import { Load, Range, useRange, Panel, Table } from './Common.jsx';
import './lab.css';

const labels = {
  views: ['Lượt xem trang', 'Tổng lượt mở trang'],
  sessions: ['Phiên truy cập', 'Phiên có sự kiện trong kỳ'],
  active: ['Người hoạt động', 'Tài khoản hoặc khách ẩn danh riêng biệt'],
  fresh: ['Người mới', 'Lần đầu xuất hiện trong dữ liệu còn lưu'],
  returning: ['Quay lại', 'Đã có sự kiện trước kỳ'],
  seconds: ['Tương tác trung bình', 'Số giây từ sự kiện đầu đến cuối mỗi phiên'],
  conversion: ['Chuyển đổi', 'Phiên có đơn chưa hủy hoặc trả / tổng phiên'],
  cart: ['Bỏ giỏ', 'Phiên thêm giỏ không đặt hàng tiếp theo / phiên thêm giỏ'],
  checkout: ['Bỏ thanh toán', 'Phiên bắt đầu thanh toán không có đơn sau đó / phiên bắt đầu thanh toán'],
  average: ['Giá trị đơn', 'Doanh thu thuần / đơn hoàn thành có theo dõi'],
  rpv: ['Doanh thu mỗi người', 'Doanh thu thuần / người hoạt động'],
  ctr: ['CTR gợi ý', 'Thẻ hiển thị có nhấp / tổng thẻ hiển thị'],
  repeat: ['Mua lại', 'Khách có nhiều đơn hoàn thành trong kỳ / khách có đơn hoàn thành'],
};
const tabs = [
  'Tổng quan',
  'Hành vi khách hàng',
  'Hành trình mua hàng',
  'Sản phẩm',
  'Tìm kiếm',
  'Giỏ hàng',
  'Hiệu quả gợi ý AI',
];
const percent = (v, n) =>
  n ? ((100 * v) / n).toLocaleString('vi-VN', { maximumFractionDigits: 1 }) + '%' : '—';
function value(k, v) {
  if (v == null) return '—';
  if (['average', 'rpv'].includes(k)) return money(v);
  return (
    v.toLocaleString('vi-VN') +
    (['conversion', 'cart', 'checkout', 'ctr', 'repeat'].includes(k) ? '%' : k === 'seconds' ? ' giây' : '')
  );
}
function Flow({ r }) {
  const lost = r.funnel.slice(1).map((v, i) => r.funnel[i] - v);
  const steps = ['Truy cập', 'Xem sách', 'Thêm vào giỏ', 'Bắt đầu thanh toán', 'Đặt hàng'];
  return (
    <Panel title="Phễu mua hàng">
      {r.funnel.map((n, i) => (
        <div className="lab-step" key={i}>
          <strong>{steps[i]}</strong>
          <progress value={n} max={r.funnel[0] || 1} />
          <b>{n} phiên</b>
          <small>
            {i > 0 &&
              'Qua bước ' +
                percent(n, r.funnel[i - 1]) +
                ' · Rời bỏ ' +
                percent(lost[i - 1], r.funnel[i - 1])}
          </small>
        </div>
      ))}
      <p>Hoàn tất cả hành trình · {percent(r.funnel[4], r.funnel[0])}</p>
      {Math.max(...lost) > 0 && (
        <p>
          Rời nhiều nhất sau bước {steps[lost.indexOf(Math.max(...lost))].toLowerCase()} · {Math.max(...lost)}{' '}
          phiên
        </p>
      )}
      <small>
        Các bước phải theo thứ tự trong kỳ, cùng phiên. Phiên kết thúc sau 30 phút không hoạt động hoặc khi
        đổi đăng nhập. Loại đơn hủy và trả hàng.
      </small>
      {r.steps.buyers > r.funnel[4] && (
        <p className="funnel-note">
          {r.steps.buyers - r.funnel[4]} phiên có đơn nhưng thiếu bước hoặc khác thứ tự.
        </p>
      )}
    </Panel>
  );
}
function Heat({ data = [] }) {
  const peak = Math.max(1, ...data.map((v) => v.n));
  return (
    <Panel title="Hoạt động theo giờ Việt Nam">
      <div className="scroll">
        <div className="lab-heat">
          <span />
          {Array.from({ length: 24 }, (_, h) => (
            <small key={h}>{h}</small>
          ))}
          {['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'].map((d, i) => (
            <React.Fragment key={d}>
              <b>{d}</b>
              {Array.from({ length: 24 }, (_, h) => {
                const n = data.find((v) => v.d === i + 1 && v.h === h)?.n || 0;
                return (
                  <span
                    key={h}
                    title={d + ' · ' + h + ' giờ · ' + n + ' lượt'}
                    style={{ background: 'rgba(17,99,74,' + (0.05 + (0.95 * n) / peak) + ')' }}
                  />
                );
              })}
            </React.Fragment>
          ))}
        </div>
      </div>
      <small>Màu đậm tương ứng nhiều hoạt động hơn. Đỉnh · {data.length ? peak : 0} sự kiện</small>
    </Panel>
  );
}
export default function Behavior() {
  const [range, set] = useRange(),
    [tab, select] = useState(0);
  const options = useLoad('/admin/options'),
    segments = useLoad('/admin/customer-segments?summary=1');
  const state = useLoad('/admin/behavior?' + new URLSearchParams(range));
  const filter = (key, label, list) => (
    <select
      aria-label={label}
      value={range[key] || ''}
      onChange={(e) => set({ ...range, [key]: e.target.value })}
    >
      <option value="">{label}</option>
      {list?.map((v) => (
        <option key={v.id} value={v.id}>
          {v.name}
        </option>
      ))}
    </select>
  );
  return (
    <>
      <Range range={range} set={set} />
      <div className="tools">
        {filter('category', 'Danh mục', options.data?.categories)}
        <input
          placeholder="Mã sách"
          aria-label="Mã sách"
          defaultValue={range.book}
          onBlur={(e) => set({ ...range, book: e.target.value.trim() })}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.target.blur();
          }}
        />
        {filter('segment', 'Nhóm RFM', segments.data?.groups)}
        {filter('device', 'Thiết bị', [
          { id: 'mobile', name: 'Điện thoại' },
          { id: 'desktop', name: 'Máy tính' },
          { id: 'tablet', name: 'Máy tính bảng' },
        ])}
      </div>
      <div className="tools lab-tabs">
        {tabs.map((t, i) => (
          <button
            key={i}
            className={i === tab ? '' : 'plain'}
            aria-pressed={tab === i}
            onClick={() => select(i)}
          >
            {t}
          </button>
        ))}
      </div>
      <Load state={state}>
        {(r) => {
          const table = (title, rows, heads, render) => (
            <Panel title={title}>
              <Table rows={rows || []} heads={heads} render={render} />
            </Panel>
          );
          const books = (title, list, k) => table(title, r[list], ['Sách', 'Lượt'], (v) => [v.name, v[k]]);
          return (
            <>
              {r.simulation && <strong>Dữ liệu mô phỏng phục vụ thực nghiệm</strong>}
              {!r.metrics.sessions && <p>Chưa có phiên phù hợp trong kỳ.</p>}
              {tab === 0 && (
                <>
                  <div className="metrics">
                    {Object.entries(labels).map(([k, [label, help]]) => (
                      <div tabIndex={0} key={k} title={help} className="card metric">
                        {label} ⓘ<strong>{value(k, r.metrics[k])}</strong>
                        <small>Kỳ trước · {value(k, r.previous[k])}</small>
                      </div>
                    ))}
                  </div>
                  <Flow r={r} />
                </>
              )}
              {tab === 1 && (
                <>
                  <Heat data={r.grid || []} />
                  {table(
                    'Tỷ lệ duy trì theo tháng',
                    r.retention,
                    ['Tháng đầu', 'Tháng hoạt động', 'Số người', 'Duy trì'],
                    (v) => [
                      v.cohort,
                      v.month,
                      v.n,
                      percent(v.n, r.retention.find((x) => x.cohort === v.cohort && x.month === v.cohort)?.n),
                    ],
                  )}
                </>
              )}
              {tab === 2 && <Flow r={r} />}
              {tab === 3 && (
                <>
                  {table(
                    'Sách được xem nhiều · đối chiếu số đơn',
                    r.products,
                    ['Sách', 'Lượt xem', 'Đơn', 'Đơn / lượt xem'],
                    (v) => [v.name, v.views, v.buys, percent(v.buys, v.views)],
                  )}
                  {table(
                    'Sách xem nhiều nhưng ít đơn',
                    r.underperforming,
                    ['Sách', 'Lượt xem', 'Đơn', 'Đơn / lượt xem'],
                    (v) => [v.name, v.views, v.buys, percent(v.buys, v.views)],
                  )}
                  <small>
                    Chọn sách từ phân vị 75 về lượt xem, có tỷ lệ đơn trên lượt xem thấp hơn tỷ lệ chung của
                    sách được xem trong kỳ.
                  </small>
                  <div className="pairs">
                    {books('Yêu thích', 'favorites', 'favorites')}
                    {books('Danh mục được xem', 'categories', 'n')}
                  </div>
                </>
              )}
              {tab === 4 && (
                <>
                  <p>{r.totals.searchClicks} lượt chọn kết quả</p>
                  <div className="pairs">
                    {['keywords', 'empty'].map((k, i) => (
                      <React.Fragment key={k}>
                        {table(i ? 'Không có kết quả' : 'Tìm nhiều', r[k], ['Từ khóa', 'Lượt'], (v) => [
                          v.keyword,
                          i ? v.empty : v.n,
                        ])}
                      </React.Fragment>
                    ))}
                  </div>
                </>
              )}
              {tab === 5 && (
                <div className="pairs">
                  {books('Thêm giỏ nhiều', 'adds', 'adds')}
                  {books('Số phiên bỏ lại trong giỏ', 'abandoned', 'abandoned')}
                </div>
              )}
              {tab === 6 && (
                <Panel title="Hiệu quả gợi ý">
                  <p>
                    {r.totals.impressions} lượt hiển thị · {r.totals.clicked} thẻ có nhấp · CTR{' '}
                    {value('ctr', r.metrics.ctr)}
                  </p>
                  <a href="/admin/recommendations">Xem kết quả từng thuật toán →</a>
                </Panel>
              )}
              <small>Bộ lọc chọn các phiên có hoạt động phù hợp. Kỳ trước có cùng số ngày.</small>
            </>
          );
        }}
      </Load>
    </>
  );
}
