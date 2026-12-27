import React, { useState, useEffect } from 'react';
import {
  PieChart,
  Pie,
  Cell,
  ScatterChart,
  Scatter,
  LineChart,
  Line,
  BarChart,
  Bar,
  RadarChart,
  Radar,
  PolarGrid,
  PolarAngleAxis,
  ResponsiveContainer,
  CartesianGrid,
  XAxis,
  YAxis,
  Legend,
  Tooltip,
} from 'recharts';
import { Panel, Load, Table, Pager, Modal, Range, useRange, useTask, workbook } from './Common.jsx';
import { api, date, money, useLoad } from '../ui.jsx';
import './lab.css';
const palette = [
  '#136449',
  '#d99538',
  '#659ac2',
  '#b46155',
  '#87ad73',
  '#84578d',
  '#318990',
  '#986344',
  '#bcc454',
  '#294269',
  '#9d9c93',
  '#6d8480',
];
const pct = (n, d) => (d ? ((100 * (n || 0)) / d).toFixed(2) + '%' : '—');
const num = (n) =>
  n == null ? '—' : Number(n.toFixed(4)).toLocaleString('vi-VN', { maximumFractionDigits: 4 });
function Chart({ title, children }) {
  return (
    <Panel title={title}>
      <div className="lab-chart">
        <ResponsiveContainer width="100%" height="100%">
          {children}
        </ResponsiveContainer>
      </div>
    </Panel>
  );
}
function Curve({ title, rows, x, y }) {
  return (
    <Chart title={title}>
      <LineChart data={rows} margin={{ left: 10, right: 20, top: 10 }}>
        <CartesianGrid strokeDasharray="4 4" vertical={false} />
        <XAxis dataKey={x} />
        <YAxis domain={['auto', 'auto']} tickFormatter={num} />
        <Tooltip formatter={num} />
        <Line dataKey={y} name={title} stroke={palette[0]} strokeWidth={2} isAnimationActive={false} />
      </LineChart>
    </Chart>
  );
}
const advice = {
  champions: 'Mời đọc trước những tựa sách sắp phát hành.',
  loyal: 'Tặng ưu đãi cho tập tiếp theo trong bộ sách yêu thích.',
  potential: 'Đề xuất sách cùng thể loại cho lần mua tiếp theo.',
  new: 'Gửi hướng dẫn chọn sách cho độc giả mới.',
  promising: 'Giới thiệu danh mục đang được quan tâm.',
  attention: 'Hỏi ý kiến về trải nghiệm mua gần nhất.',
  risk: 'Mời quay lại với ưu đãi theo sở thích.',
  cannot_lose: 'Ưu tiên hỗ trợ cá nhân và chăm sóc sau mua.',
  hibernating: 'Giới thiệu sách mới từ những tác giả đã mua.',
  lost: 'Gợi mở lại sở thích với bộ sưu tập theo mùa.',
  none: 'Giới thiệu các tựa sách dễ bắt đầu.',
  inactive: 'Mời khám phá các tựa sách mới về.',
};
function Segments() {
  const [range, set] = useRange(),
    [page, go] = useState(1),
    [group, pick] = useState(''),
    [preview, show] = useState(false);
  const state = useLoad('/admin/customer-segments?segment=' + group + '&page=' + page),
    task = useTask();
  return (
    <div className="lab-stack">
      {task.toast}
      <Panel title="Phân nhóm theo lịch sử mua hàng">
        <Range range={range} set={set} />
        <button
          disabled={task.busy}
          onClick={() =>
            task.run(async () => {
              await api('/admin/customer-segments', 'POST', range);
              go(1);
              state.retry();
              return 'Đã tính lại RFM và kiểm tra số cụm.';
            })
          }
        >
          Cập nhật phân nhóm
        </button>
        <p>
          R là số ngày từ lần mua gần nhất. F và M lần lượt là số đơn và tiền sách trong kỳ. Chỉ tính đơn hoàn
          thành, đã thanh toán.
        </p>
      </Panel>
      <Load state={state}>
        {(d) => {
          if (!d.groups.length)
            return <Panel title="Chưa phân nhóm">Chọn kỳ và cập nhật để xem kết quả.</Panel>;
          const chosen = d.groups.find((v) => v.id === group);
          const count = (...ids) =>
            d.groups.filter((v) => !ids.length || ids.includes(v.id)).reduce((n, v) => n + v.count, 0);
          const points = d.points.filter((x) => x.scores.f).map((x) => ({ ...x.scores, cluster: x.cluster }));
          const cells = Array.from(
            { length: 25 },
            (_, i) => points.filter((p) => p.r === 5 - Math.floor(i / 5) && p.f === (i % 5) + 1).length,
          );
          return (
            <>
              {d.simulation && <strong>Dữ liệu mô phỏng phục vụ thực nghiệm</strong>}
              <Panel title={'Kết quả ' + d.version + ' · ' + date(d.updated)}>
                <small>
                  Kỳ tính từ {date(d.config.gte)} đến trước {date(d.config.end)}
                </small>
                <div className="lab-kpis">
                  {[
                    ['Tổng khách', count()],
                    ['Nổi bật và trung thành', count('champions', 'loyal')],
                    ['Nguy cơ rời bỏ', count('risk', 'cannot_lose')],
                    ['Số cụm', d.clusters.length || 'Chưa đủ mẫu'],
                  ].map(([k, v]) => (
                    <div key={k}>
                      {k}
                      <strong>{v}</strong>
                    </div>
                  ))}
                </div>
              </Panel>
              <div className="lab-pair">
                <Chart title="Tỷ trọng khách theo nhóm">
                  <PieChart>
                    <Pie
                      data={d.groups.filter((g) => g.count)}
                      nameKey="name"
                      dataKey="count"
                      innerRadius="45%"
                      outerRadius="75%"
                    >
                      {d.groups
                        .filter((g) => g.count)
                        .map((g) => (
                          <Cell key={g.id} fill={palette[d.groups.indexOf(g)]} />
                        ))}
                    </Pie>
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                  </PieChart>
                </Chart>
                <Panel title="Doanh thu từng nhóm">
                  <Table
                    heads={['Nhóm', 'Khách', 'Tỷ lệ', 'Tiền sách']}
                    rows={d.groups}
                    render={(g) => [
                      <button
                        className="plain"
                        onClick={() => {
                          pick(g.id);
                          go(1);
                        }}
                      >
                        {g.name}
                      </button>,
                      g.count,
                      pct(g.count, count()),
                      money(g.amount),
                    ]}
                  />
                </Panel>
              </div>
              {d.curve.length ? (
                <>
                  <div className="lab-pair">
                    <Curve title="Elbow · tổng bình phương khoảng cách" rows={d.curve} x="k" y="inertia" />
                    <Curve title="Silhouette · độ tách cụm" rows={d.curve} x="k" y="silhouette" />
                  </div>
                  <Panel title="Đặc điểm trung bình từng cụm">
                    <Table
                      rows={d.clusters}
                      heads={['Cụm', 'Khách', 'R (ngày)', 'F (đơn)', 'M', 'Nhóm RFM trong cụm']}
                      render={(c) => [
                        c.id,
                        c.count,
                        num(c.recency),
                        num(c.frequency),
                        money(c.monetary),
                        Object.entries(c.mix)
                          .map(([id, n]) => d.groups.find((g) => g.id === id)?.name + ' (' + n + ')')
                          .join(', '),
                      ]}
                    />
                  </Panel>
                </>
              ) : (
                <Panel title="K-Means">Chưa đủ hồ sơ mua khác nhau để tính Silhouette.</Panel>
              )}
              <Panel title="Khám phá từng nhóm">
                <div className="tools">
                  <select
                    aria-label="Nhóm RFM"
                    value={group}
                    onChange={(e) => {
                      pick(e.target.value);
                      go(1);
                    }}
                  >
                    <option value="">Tất cả khách hàng</option>
                    {d.groups.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}
                      </option>
                    ))}
                  </select>
                  {chosen && (
                    <button disabled={!chosen.count} onClick={() => show(true)}>
                      Xem trước chiến dịch
                    </button>
                  )}
                </div>
                {chosen && (
                  <p>
                    {advice[group]} Giá trị đơn trung bình{' '}
                    {chosen.orders ? money(chosen.amount / chosen.orders) : '—'}.
                  </p>
                )}
                {preview && chosen && (
                  <Modal title={'Dự kiến chăm sóc · ' + chosen.name} close={() => show(false)}>
                    <p>{chosen.count} người · Bản nháp, chưa gửi thông báo.</p>
                    <p>{advice[group]}</p>
                    <label>
                      Nội dung ưu đãi
                      <textarea
                        rows="4"
                        defaultValue={
                          'Mời bạn khám phá ' +
                          (d.interests[0]?.name || d.genres[0]?.name || 'sách mới') +
                          ' tại An Nam Sách.'
                        }
                      />
                    </label>
                  </Modal>
                )}
                <div className="lab-pair">
                  {[
                    [d.interests, 'Sách yêu thích', 'Lượt'],
                    [d.genres, 'Thể loại đã mua', 'Cuốn'],
                  ].map(([rows, name, unit]) => (
                    <Table key={name} rows={rows} heads={[name, unit]} render={(r) => [r.name, r.n]} />
                  ))}
                </div>
              </Panel>
              {points.length > 0 && (
                <div className="lab-pair">
                  <Chart title="Số ngày từ lần mua gần nhất và chi tiêu">
                    <ScatterChart margin={{ left: 28 }}>
                      <CartesianGrid />
                      <XAxis dataKey="recency" type="number" name="Ngày" />
                      <YAxis
                        dataKey="monetary"
                        type="number"
                        name="Tiền sách"
                        tickFormatter={(v) => num(v / 1000) + 'k'}
                      />
                      <Tooltip />
                      <Scatter data={points} isAnimationActive={false}>
                        {points.map((p, i) => (
                          <Cell key={i} fill={palette[p.cluster || 0]} fillOpacity={0.65} />
                        ))}
                      </Scatter>
                    </ScatterChart>
                  </Chart>
                  <Panel title="Bản đồ nhiệt R × F">
                    <small>R giảm từ 5 xuống 1, F tăng từ trái sang phải. Mỗi ô hiển thị số khách.</small>
                    <div className="lab-grid">
                      {cells.map((n, i) => (
                        <span
                          key={i}
                          title={'R' + (5 - Math.floor(i / 5)) + ' F' + ((i % 5) + 1)}
                          style={{
                            background: 'rgba(25,125,86,' + (0.04 + (0.6 * n) / Math.max(...cells, 1)) + ')',
                          }}
                        >
                          {n}
                        </span>
                      ))}
                    </div>
                    <small>Hai biểu đồ dùng tối đa 5.000 hồ sơ có đơn trong kỳ.</small>
                  </Panel>
                </div>
              )}
              <Panel title={chosen?.name || 'Danh sách khách hàng'}>
                <Table
                  heads={['Khách hàng', 'Nhóm', 'Cụm', 'Điểm R/F/M', 'Số ngày', 'Đơn', 'Chi tiêu']}
                  rows={d.rows}
                  render={({ name, group, cluster, scores: s }) => [
                    name,
                    group,
                    cluster,
                    s.r ? [s.r, s.f, s.m].join('/') : '—',
                    s.recency,
                    s.frequency,
                    money(s.monetary),
                  ]}
                />
                <Pager total={d.total} set={go} page={page} />
              </Panel>
            </>
          );
        }}
      </Load>
    </div>
  );
}
const models = { popular: 'Phổ biến', content: 'Nội dung', collaborative: 'Cộng tác', hybrid: 'Kết hợp' };
const metrics = { ctr: 'CTR', conversion: 'Chuyển đổi', cart: 'Thêm giỏ', rpu: 'Doanh thu mỗi người' };
const values = {
  precision5: 'P@5',
  precision10: 'P@10',
  recall5: 'R@5',
  recall10: 'R@10',
  ndcg5: 'NDCG@5',
  ndcg10: 'NDCG@10',
  hit10: 'Hit@10',
  map10: 'MAP@10',
  coverage: 'Độ phủ',
  diversity: 'Đa dạng',
  ms: 'Độ trễ (ms)',
};
function confidence(n, total) {
  if (!total) return '—';
  const z = 1.96,
    p = (n || 0) / total,
    d = 1 + (z * z) / total,
    m = (p + (z * z) / (2 * total)) / d,
    r = (z * Math.sqrt((p * (1 - p)) / total + (z * z) / (4 * total ** 2))) / d;
  return pct(Math.max(0, m - r), 1) + ' – ' + pct(Math.min(1, m + r), 1);
}
function Experiment() {
  const state = useLoad('/admin/experiments'),
    task = useTask();
  function submit(e) {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.target));
    data.allocation = Number(data.allocation);
    data.start = new Date(data.start || Date.now()).toISOString();
    data.end = new Date(data.end).toISOString();
    if (confirm('Áp dụng thử nghiệm cho kệ Dành riêng cho bạn trong thời gian đã chọn?'))
      task.run(async () => {
        await api('/admin/experiments', 'POST', data);
        state.retry();
        return 'Đã lưu thử nghiệm.';
      });
  }
  return (
    <>
      <Panel title="Thử nghiệm trên kệ cá nhân hóa">
        {task.toast}
        <p>
          Chia nhóm ổn định theo tài khoản hoặc khách ẩn danh. Nhóm B dùng mô hình kết hợp. Quy đơn hoàn thành
          cho nhấp cuối cùng cùng phiên, cùng sách trong 24 giờ.
        </p>
        <form onSubmit={submit} className="tools">
          <label>
            Tên thử nghiệm
            <input required name="name" maxLength={100} />
          </label>
          <label>
            Đối chứng A
            <select name="baseline">
              <option value="popular">Phổ biến</option>
              <option value="content">Nội dung</option>
            </select>
          </label>
          <label>
            Phân bổ A (%)
            <input type="number" name="allocation" min="1" max="99" required defaultValue={50} />
          </label>
          <label>
            Chỉ số chính
            <select name="metric">
              {Object.entries(metrics).map(([k, v]) => (
                <option value={k} key={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label>
            Bắt đầu (trống là ngay)
            <input type="datetime-local" name="start" />
          </label>
          <label>
            Kết thúc
            <input type="datetime-local" name="end" required />
          </label>
          <button disabled={task.busy}>Tạo thử nghiệm</button>
          <button type="button" className="plain" onClick={state.retry}>
            Làm mới
          </button>
        </form>
      </Panel>
      <Load state={state}>
        {(runs) =>
          runs.length ? (
            runs.map((r) => {
              const finished = r.stopped || Date.parse(r.end) <= Date.now();
              return (
                <Panel key={r.id} title={r.name + ' · ' + metrics[r.metric]}>
                  <small>
                    {r.id} · {date(r.start)} – {date(r.end)}
                  </small>
                  <p>
                    A · {models[r.baseline]} {r.allocation}%　 B · Kết hợp {100 - r.allocation}%　
                    {finished
                      ? 'Đã kết thúc'
                      : Date.parse(r.start) > Date.now()
                        ? 'Đã lên lịch'
                        : 'Đang chạy'}
                  </p>
                  <Table
                    heads={[
                      'Nhóm',
                      'Người',
                      'Hiển thị',
                      'Nhấp',
                      'CTR',
                      'Thêm giỏ',
                      'Mua',
                      'KTC 95% mua',
                      'Tiền / người',
                    ]}
                    rows={r.groups}
                    render={(g) => [
                      g.variant,
                      g.users,
                      g.impressions,
                      g.clicks,
                      pct(g.clicked, g.impressions),
                      pct(g.carts, g.users),
                      pct(g.buyers, g.users),
                      confidence(g.buyers, g.users),
                      money((g.revenue || 0) / g.users),
                    ]}
                  />
                  <small>
                    CTR tính theo thẻ có nhấp. Khoảng Wilson cho tỷ lệ người mua, chưa kết luận nhóm chiến
                    thắng.
                  </small>
                  {!!r.groups.length && (
                    <div className="lab-chart">
                      <ResponsiveContainer>
                        <BarChart
                          data={r.groups.map((g) => ({ ...g, ctr: (100 * g.clicked) / g.impressions }))}
                        >
                          <XAxis dataKey="variant" />
                          <YAxis />
                          <Tooltip formatter={num} />
                          <Bar dataKey="ctr" name="CTR (%)" fill={palette[0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                  {!finished && (
                    <button
                      disabled={task.busy}
                      onClick={() =>
                        confirm('Dừng thử nghiệm này?') &&
                        task.run(async () => {
                          await api('/admin/experiments/' + r.id + '/stop', 'POST', {});
                          state.retry();
                        })
                      }
                    >
                      Dừng thử nghiệm
                    </button>
                  )}
                </Panel>
              );
            })
          ) : (
            <Panel title="Chưa có thử nghiệm">
              Khi có lượt hiển thị hợp lệ, số mẫu sẽ xuất hiện tại đây.
            </Panel>
          )
        }
      </Load>
    </>
  );
}
function csv(rows) {
  const a = document.createElement('a');
  a.download = 'danh-gia-ai.csv';
  a.href = URL.createObjectURL(
    new Blob(
      [
        '\ufeff' +
          rows.map((r) => r.map((v) => '"' + String(v).replaceAll('"', '""') + '"').join(',')).join('\r\n'),
      ],
      { type: 'text/csv;charset=utf-8' },
    ),
  );
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
function Results({ runs, simulation }) {
  const [id, select] = useState(''),
    [group, change] = useState('all'),
    task = useTask();
  const list = runs.filter((r) => r.kind === 'evaluate' && r.result),
    run = list.find((r) => r.id === id) || list[0];
  if (!run)
    return (
      <Panel title="Đánh giá ngoại tuyến">
        Chưa có kết quả. Chọn khoảng xác thực và kiểm thử rồi chạy đánh giá.
      </Panel>
    );
  const result = run.result,
    rows = result.test.filter((r) => r.group === group).map((r) => ({ ...r, name: models[r.method] }));
  const headers = ['Thuật toán', 'Mẫu', ...Object.values(values)];
  const fields = (r) => [r.name, r.users, ...Object.keys(values).map((k) => r[k])];
  const output = [
    ['Nguồn', 'Phiên bản', 'Mã lần chạy', 'Tập', ...headers],
    ...rows.map((r) => [
      simulation ? 'Mô phỏng' : 'Dữ liệu cửa hàng',
      result.version,
      run.id,
      group,
      ...fields(r),
    ]),
  ];
  const history = list
    .map((r) => ({
      at: date(r.createdAt),
      value: r.result.test.find((e) => e.method === 'hybrid' && e.group === group)?.ndcg10,
    }))
    .filter((t) => t.value != null)
    .reverse();
  return (
    <>
      <Panel title="So sánh cùng tập khách mua sách">
        {task.toast}
        <div className="tools">
          <select aria-label="Lần chạy" value={run.id} onChange={(e) => select(e.target.value)}>
            {list.map((r) => (
              <option key={r.id} value={r.id}>
                {date(r.createdAt)}
              </option>
            ))}
          </select>
          <select aria-label="Tập kiểm thử" value={group} onChange={(e) => change(e.target.value)}>
            <option value="all">Toàn bộ</option>
            <option value="cold">Chưa có lịch sử</option>
            <option value="warm">Đã có lịch sử</option>
          </select>
          <button disabled={!rows.length} onClick={() => csv(output)}>
            CSV
          </button>
          <button
            disabled={!rows.length || task.busy}
            onClick={() =>
              task.run(async () => {
                await workbook('danh-gia-ai', { 'Kết quả': output });
                return 'Đã xuất báo cáo.';
              })
            }
          >
            Excel
          </button>
        </div>
        <p>
          {result.version} · Seed {result.seed} · Huấn luyện trước {date(result.bounds[0])}, xác thực đến{' '}
          {date(result.bounds[1])}, kiểm thử đến trước {date(result.bounds[2])}.
        </p>
        <Table
          rows={result.validation}
          heads={['Trọng số nội dung / cộng tác / phổ biến', 'Mẫu xác thực', 'NDCG@10']}
          render={(r) => [r.weights.join(' / '), r.users, num(r.ndcg)]}
        />
        <p>
          {result.validation.length
            ? 'Trọng số chọn trên tập xác thực'
            : 'Chưa đủ mẫu xác thực, dùng trọng số mặc định'}{' '}
          · {result.blend.join(' / ')}
        </p>
        {rows.length ? (
          <Table
            heads={headers}
            rows={rows}
            render={(r) => fields(r).map((v) => (typeof v === 'number' ? num(v) : v))}
          />
        ) : (
          <p>Chưa có đủ đơn hợp lệ trong tập đã chọn.</p>
        )}
      </Panel>
      {rows.length > 0 && (
        <>
          <div className="lab-pair">
            <Chart title="Độ chính xác và độ bao phủ ở 10 vị trí">
              <BarChart data={rows}>
                <XAxis dataKey="name" />
                <YAxis width={45} />
                <Tooltip formatter={num} />
                <Legend />
                {['precision10', 'recall10', 'ndcg10'].map((k, i) => (
                  <Bar key={k} name={values[k]} dataKey={k} fill={palette[i]} />
                ))}
              </BarChart>
            </Chart>
            <Chart title="So sánh các chỉ số">
              <RadarChart
                outerRadius="65%"
                data={['ndcg10', 'recall10', 'hit10', 'precision10', 'map10'].map((k) => ({
                  name: values[k],
                  ...Object.fromEntries(rows.map((r) => [r.method, r[k]])),
                }))}
              >
                <PolarGrid />
                <PolarAngleAxis dataKey="name" />
                <Tooltip formatter={num} />
                <Legend />
                {rows.map((r, i) => (
                  <Radar
                    key={r.method}
                    dataKey={r.method}
                    name={r.name}
                    stroke={palette[i]}
                    fill={palette[i]}
                    fillOpacity={0.1}
                  />
                ))}
              </RadarChart>
            </Chart>
          </div>
          <div className="lab-pair">
            <Curve title="NDCG@10 của mô hình kết hợp" rows={history} x="at" y="value" />
            <Chart title="Thời gian tính gợi ý trung bình">
              <BarChart data={rows}>
                <XAxis dataKey="name" />
                <YAxis />
                <Tooltip formatter={num} />
                <Bar dataKey="ms" name="Mili giây" fill={palette[2]} />
              </BarChart>
            </Chart>
          </div>
        </>
      )}
    </>
  );
}
const status = { queued: 'Đợi xử lý', running: 'Đang chạy', failed: 'Lỗi', done: 'Đã xử lý' };
function Evaluation() {
  const [range, set] = useRange(),
    [tab, choose] = useState(0),
    task = useTask(),
    state = useLoad('/admin/ai-evaluation');
  const pending = state.data?.runs.some((r) => ['running', 'queued'].includes(r.status));
  useEffect(() => {
    if (pending) {
      const id = setTimeout(state.retry, 3000);
      return () => clearTimeout(id);
    }
  }, [pending, state.data]);
  function submit(body) {
    task.run(async () => {
      await api('/admin/ai-evaluation', 'POST', body);
      state.retry();
      return 'Đã đưa tác vụ vào hàng đợi.';
    });
  }
  return (
    <div className="lab-stack">
      {task.toast}
      <Load state={state}>
        {(d) => (
          <>
            <Panel title={d.service ? 'Dịch vụ AI đang hoạt động' : 'Không thể kết nối dịch vụ AI'}>
              <p>
                {d.simulation ? 'Dữ liệu mô phỏng' : 'Dữ liệu từ cơ sở dữ liệu cửa hàng'} ·{' '}
                {d.active ? 'Phiên bản đang dùng ' + d.active.id : 'Tự xây dựng theo dữ liệu hiện có'}{' '}
              </p>
              <div className="tools lab-tabs">
                {['Mô hình', 'Đánh giá ngoại tuyến', 'Thử nghiệm A/B'].map((v, i) => (
                  <button key={v} className={i === tab ? '' : 'plain'} onClick={() => choose(i)}>
                    {v}
                  </button>
                ))}
                <button className="plain" onClick={state.retry}>
                  Làm mới
                </button>
              </div>
            </Panel>
            {tab === 2 ? (
              <Experiment />
            ) : tab === 1 ? (
              <>
                <Panel title="Chọn kỳ xác thực và kiểm thử">
                  <Range range={range} set={set} />
                  <p>
                    Dùng lịch sử trước ngày bắt đầu để huấn luyện. Chia đôi kỳ theo thời gian để chọn trọng số
                    và kiểm thử độc lập.
                  </p>
                  <button
                    disabled={pending || task.busy || !d.service}
                    onClick={() => submit({ kind: 'evaluate', ...range })}
                  >
                    {pending ? 'Đang xử lý…' : 'Chạy đánh giá'}
                  </button>
                </Panel>
                <Results {...d} />
              </>
            ) : (
              <>
                <Panel title="Huấn luyện mô hình kết hợp">
                  <p>
                    Ba trọng số có tổng bằng 1. Giảm ảnh hưởng của sự kiện cũ theo thời gian. Phiên bản mới
                    cần được kích hoạt thủ công.
                  </p>
                  <form
                    className="tools"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const v = Array.from(new FormData(e.target).values(), Number);
                      submit({
                        kind: 'train',
                        blend: v.slice(0, 3),
                        weights: { view_product: v[3], favorite: v[4], add_to_cart: v[5], purchase: v[6] },
                      });
                    }}
                  >
                    {['Nội dung', 'Cộng tác', 'Phổ biến', 'Xem', 'Yêu thích', 'Giỏ hàng', 'Mua'].map(
                      (name, i) => (
                        <label key={name}>
                          {name}
                          <input
                            name={'w' + i}
                            type="number"
                            min={i < 3 ? 0 : 0.01}
                            step=".01"
                            max={i < 3 ? 1 : 20}
                            required
                            defaultValue={[0.4, 0.4, 0.2, 1, 3, 4, 5][i]}
                          />
                        </label>
                      ),
                    )}
                    <button disabled={pending || task.busy || !d.service}>
                      {pending ? 'Đang xử lý…' : 'Huấn luyện'}
                    </button>
                  </form>
                </Panel>
              </>
            )}
            {tab !== 2 && (
              <Panel title="Lịch sử huấn luyện, đánh giá và sự cố">
                <Table
                  rows={d.runs}
                  heads={[
                    'Thời điểm',
                    'Tác vụ',
                    'Phiên bản',
                    'Trạng thái',
                    'Sách',
                    'Hồ sơ',
                    'Tương tác',
                    'Thời gian',
                    'Thao tác',
                  ]}
                  render={(r) => [
                    date(r.createdAt),
                    { train: 'Huấn luyện', evaluate: 'Đánh giá', outage: 'Mất kết nối' }[r.kind],
                    <span title={r.id}>
                      {r.result?.algorithm || r.result?.version} · {r.id.slice(0, 8)}
                    </span>,
                    r.error || status[r.status],
                    r.result?.products,
                    r.result?.users,
                    r.result?.interactions,
                    r.finishedAt ? Date.parse(r.finishedAt) - Date.parse(r.createdAt) + ' ms' : null,
                    r.active ? (
                      'Đang dùng'
                    ) : r.kind === 'train' && r.status === 'done' ? (
                      <button
                        disabled={!d.service || task.busy}
                        onClick={() =>
                          confirm('Kiểm tra và chuyển sang phiên bản ' + r.id + '?') &&
                          task.run(async () => {
                            await api('/admin/ai-evaluation/' + r.id + '/activate', 'POST', {});
                            state.retry();
                          })
                        }
                      >
                        {d.active?.createdAt > r.createdAt ? 'Khôi phục' : 'Kích hoạt'}
                      </button>
                    ) : null,
                  ]}
                />
              </Panel>
            )}
          </>
        )}
      </Load>
    </div>
  );
}
export default function Lab({ page }) {
  return page === 'customer-segments' ? <Segments /> : <Evaluation />;
}
