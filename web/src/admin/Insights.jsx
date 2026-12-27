import React, { useState } from 'react';
import { useLoad, categoryArt } from '../ui.jsx';
import { Load, Range, Panel, useRange, Table } from './Common.jsx';
import { Editor } from './Editor.jsx';

export function SettingsPage() {
  const state = useLoad('/admin/settings');
  return (
    <Load state={state}>{(data) => <Editor page="settings" row={{ name: 'An Nam Sách', ...data }} />}</Load>
  );
}
const percent = (v) => (v == null ? '—' : v.toLocaleString('vi-VN') + '%');
function KPIs({ values }) {
  return (
    <div className="metrics">
      {Object.entries(values).map(([k, v]) => (
        <div className="card metric" key={k}>
          {k}
          <strong>{v}</strong>
        </div>
      ))}
    </div>
  );
}
function Preview() {
  const [id, set] = useState('');
  const users = useLoad('/admin/customers');
  const rec = useLoad('/admin/recommendations?userId=' + encodeURIComponent(id));
  return (
    <>
      <label>
        Tài khoản thử nghiệm{' '}
        <select value={id} onChange={(e) => set(e.target.value)}>
          <option value="">Khách mới</option>
          {users.data?.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name} · {u.email}
            </option>
          ))}
        </select>
      </label>
      <Load state={rec}>
        {({ service, products, events, preview }) => (
          <>
            <Panel title={service ? 'Dịch vụ đang hoạt động' : 'Dịch vụ chưa sẵn sàng'}>
              <p>
                {products} đầu sách · {events} sự kiện xem, thêm giỏ và mua trong kho dữ
                liệu.
              </p>
              <p>Mô hình {preview.version} · Nội dung TF-IDF, cộng tác theo sách và độ phổ biến.
              <a href="/admin/ai-evaluation"> Quản lý phiên bản và đánh giá →</a></p>
              {preview.degraded&&<p>Đang dùng danh sách dự phòng.</p>}
            </Panel>
            <Panel title={preview.algorithm === 'popular' ? 'Gợi ý phổ biến' : 'Gợi ý cá nhân hóa'}>
              <Table
                heads={['Bìa', 'Sách', 'Điểm', 'Lý do']}
                rows={preview.items}
                render={(b) => [
                  <img className="thumb" loading="lazy" src={b.coverUrl || categoryArt(b.categoryId)} alt="" />,
                  b.name,
                  b.score,
                  b.reason,
                ]}
              />
            </Panel>
          </>
        )}
      </Load>
    </>
  );
}
export function Insights() {
  const [range, set] = useRange(),
    state = useLoad('/admin/analytics?' + new URLSearchParams(range));
  return (
    <>
      <Range range={range} set={set} />
      <Load state={state}>
        {(r) =>
          (
            <>
              <KPIs
                values={{
                  'Khách có gợi ý': r.people,
                  'Lượt hiển thị': r.impressionCount,
                  'Lượt nhấp': r.clickCount,
                  CTR: percent(r.ctr),
                  'Chuyển đổi': percent(r.aiConversion),
                }}
              />
              <p>
                CTR tính theo thẻ hiển thị có nhấp. Chuyển đổi tính theo phiên nhấp rồi mua đúng sách trong
                kỳ.
              </p>
              <Panel title="Hiệu quả theo thuật toán">
                <Table
                  heads={['Phiên bản', 'Hiển thị', 'Lượt nhấp', 'Thẻ có nhấp', 'CTR']}
                  rows={r.versions}
                  render={(v) => [v.version, v.impressions, v.clicks, v.clicked, percent(v.ctr)]}
                />
              </Panel>
              <Preview />
          </>
        )}
      </Load>
    </>
  );
}
