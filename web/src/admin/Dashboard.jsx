import React from 'react';
import {
  LineChart,
  Line,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  PieChart,
  Pie,
  ResponsiveContainer,
} from 'recharts';
import {
  Wallet,
  ShoppingBag,
  Users,
  LibraryBig,
  Clock3,
  Truck,
  PackageOpen,
  Ban,
  ChartLine,
  BookOpen,
  Repeat,
  Coins,
} from 'lucide-react';
import { money, date, statuses, useLoad } from '../ui.jsx';
import { Load, Panel, Range, useRange, Table, OrdersTable, useTask, workbook } from './Common.jsx';

const cards = [
  ['revenue', 'Tổng doanh thu', Wallet, money],
  ['orders', 'Tổng đơn hàng', ShoppingBag],
  ['customers', 'Khách hàng', Users],
  ['books', 'Đầu sách', LibraryBig],
  ['pending', 'Chờ xác nhận', Clock3],
  ['shipping', 'Đang giao hàng', Truck],
  ['low', 'Sắp hết hàng', PackageOpen],
  ['cancelled', 'Tỷ lệ hủy', Ban, (v) => v.toLocaleString('vi-VN') + '%'],
  ['average', 'Trung bình mỗi đơn', Coins, money],
  ['units', 'Sách bán ra', BookOpen],
  ['returning', 'Khách mua lại', Repeat, (v) => v.toLocaleString('vi-VN') + '%'],
  ['profit', 'Lợi nhuận gộp', ChartLine, money],
];
const palette = ['#226349', '#d59d42', '#6a94b4', '#a77eac', '#8fb184', '#b96251', '#86beba', '#815039'];
function Plot({ rows, field, label }) {
  const line = field === 'revenue',
    Chart = line ? LineChart : BarChart;
  return (
    <Panel title={label}>
      <ResponsiveContainer width="100%" height={245}>
        <Chart data={rows} margin={{ left: 0, right: 14, top: 14 }}>
          <CartesianGrid vertical={false} stroke="#e8eee9" strokeDasharray="4 4" />
          <XAxis
            dataKey="label"
            tickFormatter={(v) => v.split('-').reverse().join('/')}
            minTickGap={25}
            axisLine={false}
            tickLine={false}
          />
          <YAxis
            width={64}
            tickFormatter={(n) => n.toLocaleString('vi-VN', { notation: 'compact' })}
            allowDecimals={false}
            axisLine={false}
            tickLine={false}
          />
          <Tooltip
            labelFormatter={(v) => String(v).split('-').reverse().join('/')}
            formatter={(v) => [line ? money(v) : v, line ? 'Doanh thu' : 'Đơn hàng']}
          />
          {line ? (
            <Line
              type="monotone"
              strokeWidth={3}
              isAnimationActive={false}
              dot={rows.length <= 7}
              dataKey={field}
              stroke={palette[0]}
            />
          ) : (
            <Bar
              isAnimationActive={false}
              maxBarSize={48}
              dataKey={field}
              fill="#c7974f"
              radius={[4, 4, 0, 0]}
            />
          )}
        </Chart>
      </ResponsiveContainer>
    </Panel>
  );
}
function BooksTable({ title, rows }) {
  return (
    <Panel title={title}>
      <Table
        heads={['Tên sách', 'Số cuốn', 'Doanh thu']}
        rows={rows}
        render={(r) => [r.name, r.units, money(r.revenue)]}
      />
    </Panel>
  );
}
export function Dashboard({ page }) {
  const [range, set] = useRange(),
    report = page === 'reports',
    task = useTask();
  const state = useLoad('/admin/' + page + '?' + new URLSearchParams(range));
  return (
    <>
      <Range group range={range} set={set} />
      <Load state={state}>
        {(r) => {
          const rows = cards.slice(0, report ? 12 : 8),
            stats = { ...r.stats, low: r.low.length };
          const slices = r.status.map(([key, value], i) => ({
            name: statuses[key],
            value,
            fill: palette[i],
          }));
          const sales = (data) => [
            ['Tên', 'Số cuốn', 'Doanh thu'],
            ...data.map((x) => [x.name, x.units, x.revenue]),
          ];
          return (
            <>
              {report && (
                <div className="tools">
                  <button onClick={() => window.print()}>In / Lưu PDF</button>
                  <button
                    disabled={task.busy}
                    onClick={() =>
                      task.run(async () => {
                        await workbook('Doanh thu', {
                          'Tổng hợp': [
                            ['Chỉ số', 'Kỳ này', 'Kỳ trước'],
                            ...rows.map(([k, v]) => [v, stats[k], r.previous[k]]),
                          ],
                          'Theo kỳ': [
                            ['Thời gian', 'Doanh thu', 'Đơn'],
                            ...r.series.map((p) => [p.label, p.revenue, p.orders]),
                          ],
                          Sách: sales(r.titles),
                          'Danh mục': sales(r.groups),
                          'Bán chậm': sales(r.slow),
                        });
                        return 'Đã xuất báo cáo.';
                      })
                    }
                  >
                    Xuất Excel
                  </button>
                  {task.toast}
                </div>
              )}
              <div className="metrics">
                {rows.map(([k, title, Icon, format]) => {
                  const v = stats[k],
                    old = r.previous[k],
                    delta = old && v != null ? Math.round(((v - old) * 1000) / old) / 10 : null;
                  return (
                    <section className="card metric" key={k}>
                      <div>
                        <Icon size={18} />
                        {title}
                      </div>
                      <strong>{v == null ? '—' : format ? format(v) : v.toLocaleString('vi-VN')}</strong>
                      {delta != null && (
                        <small>
                          {delta > 0 ? '+' : ''}
                          {delta.toLocaleString('vi-VN')}% so với kỳ trước
                        </small>
                      )}
                    </section>
                  );
                })}
              </div>
              <div className="pairs">
                <Plot label="Doanh thu theo thời gian" rows={r.series} field="revenue" />
                <Plot label="Số đơn đặt" rows={r.series} field="orders" />
                <Panel title="Trạng thái đơn hàng">
                  {slices.length ? (
                    <div className="donut">
                      <PieChart width={180} height={180}>
                        <Pie data={slices} dataKey="value" innerRadius={53} outerRadius={84} />
                        <Tooltip />
                      </PieChart>
                      <div>
                        {slices.map((s) => (
                          <p key={s.name}>
                            <i style={{ background: s.fill }} />
                            {s.name} · {s.value} ({Math.round((s.value * 100) / stats.orders)}%)
                          </p>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <p>Chưa có đơn hàng trong kỳ.</p>
                  )}
                </Panel>
                <Panel title="Sách bán theo danh mục">
                  {!r.groups.length && <p>Chưa có sách bán ra.</p>}
                  {r.groups.map((g) => (
                    <div key={g.name} className="meter">
                      <span>
                        {g.name} · {g.units} cuốn
                      </span>
                      <b>{money(g.revenue)}</b>
                      <progress value={g.units} max={r.groups[0].units} />
                    </div>
                  ))}
                </Panel>
              </div>
              <p className="quiet">
                Doanh thu tính theo ngày đặt của đơn hoàn thành đã thu tiền, sau giảm giá và loại phí giao
                hàng. Khách mua lại có ít nhất hai đơn như vậy trong kỳ. Dấu — biểu thị thiếu dữ liệu.
              </p>
              {report ? (
                <Panel title="Phương thức thanh toán">
                  <Table rows={r.methods} heads={['Hình thức', 'Đơn hoàn thành']} render={(x) => x} />
                </Panel>
              ) : (
                <Panel title="10 đơn gần nhất">
                  <OrdersTable short rows={r.recent} />
                </Panel>
              )}
              <div className="pairs">
                <BooksTable title="10 sách bán chạy" rows={r.titles.slice(0, 10)} />
                <Panel title="Khách hàng mua nhiều">
                  <Table
                    heads={['Họ tên', 'Đơn', 'Chi tiêu']}
                    rows={r.clients}
                    render={(c) => [c.name, c.orders, money(c.total)]}
                  />
                </Panel>
                {report ? (
                  <>
                    <BooksTable title="Sách bán chậm" rows={r.slow} />
                    {r.estimated > 0 && (
                      <p>
                        {r.estimated} đơn cũ thiếu mức giảm từng sách. Báo cáo phân bổ theo giá trị tiền sách
                        trong đơn.
                      </p>
                    )}
                    <BooksTable title="Doanh thu từng đầu sách" rows={r.titles} />
                  </>
                ) : (
                  <>
                    <Panel title="Sách sắp hết hàng">
                      <Table
                        rows={r.low}
                        heads={['Tên sách', 'Tồn', 'Ngưỡng']}
                        render={(b) => [b.name, b.stock, b.threshold]}
                      />
                    </Panel>
                    <Panel title="Hoạt động quản trị">
                      <Table
                        rows={r.activity}
                        heads={['Thời gian', 'Người thực hiện', 'Hoạt động']}
                        render={(e) => [date(e.at), e.actor, e.action + ' · ' + e.target]}
                      />
                    </Panel>
                  </>
                )}
              </div>
            </>
          );
        }}
      </Load>
    </>
  );
}
