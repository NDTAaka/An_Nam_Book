import React, { useEffect } from 'react';
import { api, date, money, payment, Result, useLoad, useAction } from './ui.jsx';
export async function pay(id) {
  const { url } = await api('/payments/' + id + '/start', 'POST', {});
  location.assign(url);
}
export function Methods({ value, set }) {
  const state = useLoad('/payment-methods');
  return (
    <fieldset className="pay-methods">
      <legend>Phương thức thanh toán</legend>
      {(state.data || ['COD']).map((k) => (
        <label key={k}>
          <input type="radio" name="method" value={k} checked={value === k} onChange={() => set(k)} />
          <b>{k === 'MOMO' ? 'MoMo' : k}</b>
          <span>{k === 'COD' ? 'Thanh toán khi nhận hàng' : 'Thanh toán thử nghiệm · Sandbox'}</span>
        </label>
      ))}
      {state.error && <small>Chưa tải được các cổng trực tuyến.</small>}
    </fieldset>
  );
}
export function PaymentPage({ id }) {
  const state = useLoad('/orders/' + encodeURIComponent(id)),
    action = useAction();
  const o = state.data;
  useEffect(() => {
    if (!['pending', 'processing'].includes(o?.payment)) return;
    const timer = setInterval(
      () =>
        api('/orders/' + id)
          .then((next) => {
            if (next.payment !== o.payment) state.setData(next);
          })
          .catch(() => {}),
      5000,
    );
    return () => clearInterval(timer);
  }, [id, o?.payment]);
  return (
    <Result state={state}>
      {(order) => (
        <section className="panel">
          <h1>{payment[order.payment]}</h1>
          <p>
            {order.code} · {date(order.createdAt)} · {order.method}
          </p>
          <h2>{money(order.total)}</h2>
          {order.method !== 'COD' && order.status === 'pending' && (
            <>
              {['unpaid', 'failed'].includes(order.payment) && (
                <button disabled={action.busy} onClick={() => action.run(() => pay(id))}>
                  Thanh toán lại
                </button>
              )}
              {['processing', 'pending'].includes(order.payment) && (
                <>
                  <p>Đang chờ cổng thanh toán xác minh. Đơn được giữ tối đa 15 phút.</p>
                  <button
                    disabled={action.busy}
                    onClick={() =>
                      action.run(async () => {
                        await api('/payments/' + id + '/query', 'POST', {});
                        state.retry();
                      })
                    }
                  >
                    Kiểm tra giao dịch
                  </button>
                </>
              )}
            </>
          )}
          <p role="status">{action.message}</p>
          <a href={'/don/' + id}>Xem đơn hàng →</a>
        </section>
      )}
    </Result>
  );
}
