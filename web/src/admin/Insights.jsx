import React, { useState } from 'react';
import { api, date, useLoad, categoryArt } from '../ui.jsx';
import { Load, Range, Panel, useRange, Table, useTask } from './Common.jsx';
import { Editor } from './Editor.jsx';

export function SettingsPage() {
  const state = useLoad('/admin/settings');
  return (
    <Load state={state}>
      {(data) => <Editor page="settings" row={{ name: 'An Nam Sách', ...data }} />}
    </Load>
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
  const [id, set] = useState(''),
    task = useTask();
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
        {({ service, products, events, preview, history }) => (
          <>
            <Panel title={service ? 'Dịch vụ đang hoạt động' : 'Dịch vụ chưa sẵn sàng'}>
              <p>
                {service?.version} · {products} đầu sách · {events} sự kiện xem, thêm giỏ và mua trong kho dữ
                liệu.
              </p>
              <p>
                Xếp hạng theo nội dung bằng TF-IDF và độ tương đồng cosine. Khi có bạn đọc mua sách liên quan,
                điểm kết hợp 70% nội dung và 30% đồng mua. Khách mới dùng mức độ phổ biến trong 30 ngày.
              </p>
              <p>
                Lần huấn luyện TF-IDF gần nhất ·{' '}
                {history[0] ? date(history[0].at) : 'Chưa có lần huấn luyện thủ công.'}
              </p>
              <button
                disabled={!service || !products || task.busy || service.training}
                onClick={() =>
                  task.run(async () => {
                    await api('/admin/recommendations/refit', 'POST');
                    rec.retry();
                    return 'Đã tính lại ma trận TF-IDF.';
                  })
                }
              >
                {task.busy || service?.training ? 'Đang huấn luyện…' : 'Huấn luyện lại TF-IDF'}
              </button>
              {task.toast}
              <Table
                heads={['Thời điểm', 'Người thực hiện', 'Dữ liệu']}
                rows={history}
                render={(h) => [date(h.at), h.actor, h.target]}
              />
            </Panel>
            <Panel title={preview.version === 'popular-v1' ? 'Gợi ý phổ biến' : 'Gợi ý cá nhân hóa'}>
              <Table
                heads={['Bìa', 'Sách', 'Điểm', 'Lý do']}
                rows={preview.items}
                render={(b) => [
                  <img className="thumb" src={b.coverUrl || categoryArt(b.categoryId)} alt="" />,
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
const lists = {
  views: 'Sách được xem nhiều',
  keywords: 'Từ khóa phổ biến',
  empty: 'Tìm kiếm không có kết quả',
  categories: 'Lượt xem theo danh mục',
  favorites: 'Lượt thêm yêu thích',
  adds: 'Lượt thêm giỏ',
  hours: 'Khung giờ hoạt động',
};
export function Insights({ page }) {
  const [range, set] = useRange(),
    state = useLoad('/admin/analytics?' + new URLSearchParams(range));
  return (
    <>
      <Range range={range} set={set} />
      <Load state={state}>
        {(r) =>
          page === 'recommendations' ? (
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
              <Preview />
            </>
          ) : (
            <>
              <KPIs
                values={{
                  'Lượt vào trang': r.visits,
                  'Số phiên': r.sessions,
                  'Bỏ giỏ': percent(r.abandonment),
                  'Chuyển đổi': percent(r.conversion),
                }}
              />
              <Panel title="Phễu mua hàng">
                {['Xem sản phẩm', 'Thêm vào giỏ hàng', 'Bắt đầu thanh toán', 'Đặt hàng thành công'].map(
                  (label, i) => (
                    <div className="meter" key={label}>
                      <span>{label}</span>
                      <b>{r.funnel[i]} phiên</b>
                      <progress max={r.funnel[0] || 1} value={r.funnel[i]} />
                    </div>
                  ),
                )}
                <p>
                  Mỗi phiên tính một lần theo thứ tự các bước trong kỳ, kết thúc sau 30 phút không hoạt động.
                  Chuyển đổi là tỷ lệ phiên có đơn. Bỏ giỏ là tỷ lệ phiên thêm giỏ chưa đặt hàng sau đó.
                </p>
                <p>Lượt chọn sách từ tìm kiếm · {r.searchClicks}</p>
              </Panel>
              <div className="pairs">
                {Object.entries(lists).map(([k, v]) => (
                  <Panel key={k} title={v}>
                    <Table heads={['Nội dung', 'Lượt']} rows={r.lists[k]} render={(x) => x} />
                  </Panel>
                ))}
              </div>
            </>
          )
        }
      </Load>
    </>
  );
}
