import React, { useState } from 'react';
import { api, date, money, useLoad, statuses, categoryArt } from '../ui.jsx';
import { Load, Modal, Table, Panel, OrdersTable, Badge, payment, useTask } from './Common.jsx';
import { Pager } from './Common.jsx';

const next = {
  pending: 'confirmed',
  confirmed: 'preparing',
  preparing: 'shipping',
  shipping: 'delivered',
  delivered: 'completed',
};
const eventNames = {
  session_start:'Bắt đầu phiên',view_category:'Xem danh mục',filter_product:'Lọc sách',update_cart_quantity:'Đổi số lượng',remove_favorite:'Bỏ yêu thích',payment_started:'Bắt đầu trả tiền',payment_success:'Thanh toán thành công',payment_failed:'Thanh toán lỗi',refund:'Hoàn tiền',cancel_order:'Hủy hoặc trả hàng',rate_product:'Đánh giá',
  visit: 'Truy cập',
  view_product: 'Xem sách',
  search: 'Tìm kiếm',
  search_click: 'Chọn kết quả',
  favorite: 'Yêu thích',
  add_to_cart: 'Thêm giỏ',
  remove_cart: 'Xóa khỏi giỏ',
  checkout: 'Thanh toán',
  purchase: 'Đặt đơn',
  impression: 'Hiện gợi ý',
  click: 'Nhấp gợi ý',
};
export function Customer({ row, close }) {
  const [page, set] = useState(1);
  const state = useLoad('/admin/customers/' + row.id + '?page=' + page);
  return (
    <Modal title={row.name} close={close}>
      <Load state={state}>
        {({ customer, orders, events }) => (
          <div className="stack">
            <p>
              {customer.email} · {customer.phone} · {row.segment}
            </p>
            <Panel title="Lịch sử mua">
              <OrdersTable short rows={orders.rows} />
              <Pager total={orders.total} page={page} set={set} />
            </Panel>
            <Panel title="Yêu thích">
              {customer.favorites.map((f) => f.product.name).join(', ') || 'Chưa có sách.'}
            </Panel>
            <Panel title="Hành vi">
              {events.map((e) => (
                <p key={e.type}>
                  {eventNames[e.type]} · {e._count}
                </p>
              ))}
            </Panel>
          </div>
        )}
      </Load>
    </Modal>
  );
}
export function OrderDetail({ id }) {
  const path = '/admin/orders/' + id,
    state = useLoad(path),
    task = useTask(),
    [pending, set] = useState(null);
  function confirm(e) {
    e.preventDefault();
    const reason = e.target.elements.reason?.value;
    task.run(async () => {
      try {
        await api(path, 'PATCH', { ...pending, reason, expectedRevision: state.data.revision });
      } catch (error) {
        if (error.status === 409) {
          set(null);
          state.retry();
        }
        throw error;
      }
      set(null);
      state.retry();
      return 'Đã cập nhật đơn.';
    });
  }
  function print(packing) {
    document.body.classList.toggle('packing', packing);
    window.print();
    document.body.classList.remove('packing');
  }
  return (
    <Load state={state}>
      {(o) => (
        <>
          <div className="tools">
            <a href="/admin/orders">← Danh sách đơn</a>
            <button onClick={() => print(true)}>In phiếu đóng gói</button>
            <button onClick={() => print(false)}>In / Lưu đơn PDF</button>
          </div>
          <section className="card order-sheet">
            <h2 className="packing-title">Phiếu đóng gói</h2>
            <h2>
              {o.code} · {date(o.createdAt)}
            </h2>
            <Badge value={o.status} /> <Badge value={o.payment} />
            <div className="pairs">
              <div>
                <h3>Khách hàng</h3>
                {o.user.name}
                <p>
                  {o.user.email} · {o.user.phone}
                </p>
              </div>
              <div>
                <h3>Người nhận</h3>
                {o.recipient} · {o.phone}
                <p>{o.address}</p>
                <p>Ghi chú · {o.note || '—'}</p>
              </div>
            </div>
            <p>
              Đơn vị vận chuyển · {o.carrier || '—'}　 Mã vận đơn · {o.tracking || '—'}
            </p>
            <Table
              heads={['Bìa', 'Mã', 'Tên sách', 'Số lượng', 'Đơn giá', 'Giảm', 'Sau giảm']}
              rows={o.items}
              render={(i) => [
                <img className="thumb" loading="lazy" src={i.coverUrl || categoryArt('')} alt="" />,
                i.productId,
                i.title,
                i.quantity,
                money(i.price),
                i.lineDiscount == null && o.discount > o.shippingDiscount ? '—' : money(i.lineDiscount ?? 0),
                i.lineDiscount == null && o.discount > o.shippingDiscount
                  ? '—'
                  : money(i.price * i.quantity - (i.lineDiscount ?? 0)),
              ]}
            />
            <p>
              Tiền sách · {money(o.items.reduce((s, i) => s + i.quantity * i.price, 0))}　Phí giao ·{' '}
              {money(o.shippingFee)}　Mã · {o.coupon || '—'}　Giảm · {money(o.discount)}
            </p>
            <h3>
              Tổng thanh toán · {money(o.total)} · {o.method}
            </h3>
          </section>
          <div className="tools">
            {o.method==='COD' && o.payment === 'refund_pending' && (
              <button onClick={() => set({ payment: 'refunded' })}>Ghi nhận hoàn tiền</button>
            )}
            {next[o.status] && (
              <button onClick={() => set({ status: next[o.status] })}>
                {o.status === 'pending' ? 'Xác nhận đơn' : statuses[next[o.status]]}
              </button>
            )}
            {['pending', 'confirmed', 'preparing'].includes(o.status) && (
              <button className="bad" onClick={() => set({ status: 'cancelled' })}>
                Hủy đơn
              </button>
            )}
            {['shipping', 'delivered', 'completed'].includes(o.status) && (
              <button onClick={() => set({ status: 'returned' })}>Hoàn trả</button>
            )}
          </div>
          {!['cancelled', 'returned'].includes(o.status) && (
            <form
              className="tools"
              onSubmit={(e) => {
                e.preventDefault();
                set(Object.fromEntries(new FormData(e.target)));
              }}
            >
              <label>
                Đơn vị vận chuyển
                <input name="carrier" defaultValue={o.carrier} />
              </label>
              <label>
                Mã vận đơn
                <input name="tracking" defaultValue={o.tracking} />
              </label>
              <select disabled={o.method!=='COD'} aria-label="Thanh toán" name="payment" defaultValue={o.payment}>
                {o.payment === 'unpaid' && <option value="unpaid">Chưa thanh toán</option>}
                <option value="paid">Đã thanh toán</option>
              </select>
              <button>Cập nhật thông tin</button>
            </form>
          )}
          <div className="history">
            <Panel title="Lịch sử đơn hàng">
              <ol>
                {!o.history.some((h) => h.status === 'pending') && <li>{date(o.createdAt)} · Đặt hàng</li>}
                {o.history.length ? (
                  o.history.map((h) => (
                    <li key={h.id}>
                      {date(h.at)} · {statuses[h.status]} · {payment[h.payment]}
                      <p>
                        {h.actor} · {h.note}
                      </p>
                    </li>
                  ))
                ) : (
                  <li>Đơn cũ chưa có nhật ký thao tác.</li>
                )}
              </ol>
            </Panel>
          </div>
          {pending ? (
            <Modal
              close={() => set(null)}
              title={statuses[pending.status] || 'Cập nhật vận chuyển và thanh toán'}
            >
              <form onSubmit={confirm}>
                {['cancelled', 'returned'].includes(pending.status) && (
                  <label>
                    Lý do hoàn kho
                    <textarea name="reason" required />
                  </label>
                )}
                {pending.payment === 'refunded' && (
                  <p>
                    Chỉ xác nhận sau khi đã trả lại {money(o.total)} cho khách. Thao tác này chỉ ghi nhận kết
                    quả hoàn tiền.
                  </p>
                )}
                {o.payment === 'paid' && ['returned', 'cancelled'].includes(pending.status) && (
                  <p>Đơn sẽ chuyển sang chờ hoàn tiền.</p>
                )}
                {pending.status === 'completed' && <p>Xác nhận đã thu đủ tiền.</p>}
                <button disabled={task.busy}>Xác nhận</button>
                {task.toast}
              </form>
            </Modal>
          ) : (
            task.toast
          )}
        </>
      )}
    </Load>
  );
}
