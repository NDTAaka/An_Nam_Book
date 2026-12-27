import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { fail } from './security.js';

const env = process.env;
const reference = () => randomUUID().replaceAll('-', '');
const date = (d) => new Date(+d + 25200000).toISOString().replace(/\D/g, '').slice(0, 14);
const sign = (key, text, algo = 'sha256') => createHmac(algo, key).update(text).digest('hex');
function verify(expected, actual) {
  if (
    typeof actual !== 'string' ||
    !/^([\da-f]{2})+$/i.test(actual) ||
    actual.length !== expected.length ||
    !timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(actual, 'hex'))
  )
    fail(400, 'Chữ ký không hợp lệ.');
}
async function post(url, data) {
  const r = await fetch(url, {
    method: 'POST',
    body: JSON.stringify(data),
    headers: { 'Content-Type': 'application/json' },
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) fail(503, 'Không thể kết nối cổng thử nghiệm.');
  return r.json();
}
export function methods() {
  const list = ['COD'];
  if (!/^https:\/\/[^/]+$/.test(env.PAYMENT_PUBLIC_ORIGIN || '')) return list;
  if (env.VNPAY_TMN_CODE && env.VNPAY_HASH_SECRET) list.push('VNPAY');
  if (env.MOMO_PARTNER_CODE && env.MOMO_ACCESS_KEY && env.MOMO_SECRET_KEY) list.push('MOMO');
  return list;
}
export function vnQuery(data) {
  const params = new URLSearchParams();
  for (const k of Object.keys(data).sort()) {
    if (!k.startsWith('vnp_') || ['vnp_SecureHashType', 'vnp_SecureHash'].includes(k)) continue;
    if (Array.isArray(data[k])) fail(400, 'Trùng tham số.');
    params.append(k, data[k]);
  }
  return params.toString();
}
function vnpay() {
  const tmn = env.VNPAY_TMN_CODE,
    hash = (s) => sign(env.VNPAY_HASH_SECRET, s, 'sha512');
  function parse(d, query = false) {
    if (d.vnp_TmnCode !== tmn || !d.vnp_TxnRef || !/^\d+00$/.test(d.vnp_Amount))
      fail(400, 'Dữ liệu giao dịch không hợp lệ.');
    const success = d.vnp_ResponseCode === '00' && d.vnp_TransactionStatus === '00';
    return {
      id: d.vnp_TxnRef,
      amount: Number(d.vnp_Amount) / 100,
      ref: String(d.vnp_TransactionNo || ''),
      state: success
        ? 'paid'
        : query && !['02', '04'].includes(d.vnp_TransactionStatus)
          ? 'processing'
          : 'failed',
    };
  }
  const fields =
    'ResponseId Command ResponseCode Message TmnCode TxnRef Amount BankCode PayDate TransactionNo TransactionType TransactionStatus OrderInfo';
  async function send(a, ip, refund) {
    const extra = refund ? { TransactionType: refund.full ? '02' : '03' } : {};
    const body = {
      RequestId: refund?.id || reference(),
      Version: '2.1.0',
      Command: refund ? 'refund' : 'querydr',
      TmnCode: tmn,
      ...extra,
      TxnRef: a.id,
      ...(refund ? { Amount: String(refund.amount * 100), TransactionNo: a.providerRef } : {}),
      TransactionDate: date(a.createdAt),
      ...(refund ? { CreateBy: 'AnNamSach' } : {}),
      CreateDate: date(Date.now()),
      IpAddr: ip,
      OrderInfo: 'Don hang ' + a.id,
    };
    const result = await post('https://sandbox.vnpayment.vn/merchant_webapi/api/transaction', {
      ...Object.fromEntries(Object.entries(body).map(([k, v]) => ['vnp_' + k, v])),
      vnp_SecureHash: hash(Object.values(body).join('|')),
    });
    const names = fields + (refund ? '' : ' PromotionCode PromotionAmount');
    verify(
      hash(
        names
          .split(' ')
          .map((k) => result['vnp_' + k] ?? '')
          .join('|'),
      ),
      result.vnp_SecureHash,
    );
    if (
      result.vnp_Command !== body.Command ||
      result.vnp_TxnRef !== a.id ||
      result.vnp_TmnCode !== tmn ||
      result.vnp_ResponseCode !== '00'
    )
      fail(409, 'Chưa đối soát được giao dịch.');
    if (refund)
      return {
        ok:
          result.vnp_TransactionStatus === '00' &&
          Number(result.vnp_Amount) === refund.amount * 100 &&
          Boolean(result.vnp_TransactionNo),
        ref: result.vnp_TransactionNo,
      };
    return parse(result, true);
  }
  return {
    create(a, p, ip) {
      const q = vnQuery({
        vnp_Version: '2.1.0',
        vnp_Command: 'pay',
        vnp_TmnCode: tmn,
        vnp_Amount: p.amount * 100,
        vnp_CurrCode: 'VND',
        vnp_TxnRef: a.id,
        vnp_OrderInfo: 'Thanh toan ' + a.id,
        vnp_OrderType: 'other',
        vnp_Locale: 'vn',
        vnp_IpAddr: ip,
        vnp_CreateDate: date(a.createdAt),
        vnp_ExpireDate: date(p.expiresAt),
        vnp_ReturnUrl: env.PAYMENT_PUBLIC_ORIGIN + '/api/payments/return/VNPAY',
      });
      return 'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html?' + q + '&vnp_SecureHash=' + hash(q);
    },
    callback(data) {
      verify(hash(vnQuery(data)), data.vnp_SecureHash);
      return parse(data);
    },
    query: send,
    refund: send,
  };
}
function momo() {
  const partnerCode = env.MOMO_PARTNER_CODE;
  function signature(data, fields) {
    return sign(
      env.MOMO_SECRET_KEY,
      'accessKey=' +
        env.MOMO_ACCESS_KEY +
        '&' +
        fields
          .split(' ')
          .map((k) => k + '=' + data[k])
          .join('&'),
    );
  }
  async function send(endpoint, data, fields) {
    const body = { partnerCode, lang: 'vi', ...data };
    const r = await post('https://test-payment.momo.vn/v2/gateway/api/' + endpoint, {
      ...body,
      signature: signature(body, fields),
    });
    if (r.partnerCode !== partnerCode || r.orderId !== body.orderId || r.requestId !== body.requestId)
      fail(409, 'Sai mã giao dịch.');
    return r;
  }
  function parse(d) {
    if (d.partnerCode !== partnerCode || !d.orderId || !Number.isSafeInteger(+d.amount))
      fail(400, 'Giao dịch không hợp lệ.');
    return {
      id: d.orderId,
      amount: +d.amount,
      ref: String(d.transId || ''),
      state:
        d.resultCode === 0
          ? 'paid'
          : [1000, 7000, 7002, 9000].includes(d.resultCode)
            ? 'processing'
            : 'failed',
    };
  }
  return {
    async create(a, p) {
      const r = await send(
        'create',
        {
          requestId: a.id,
          orderId: a.id,
          amount: p.amount,
          orderInfo: 'Thanh toan ' + a.id,
          requestType: 'captureWallet',
          redirectUrl: env.PAYMENT_PUBLIC_ORIGIN + '/api/payments/return/MOMO',
          ipnUrl: env.PAYMENT_PUBLIC_ORIGIN + '/api/payments/ipn/MOMO',
          extraData: '',
          autoCapture: true,
        },
        'amount extraData ipnUrl orderId orderInfo partnerCode redirectUrl requestId requestType',
      );
      if (r.resultCode !== 0 || !r.payUrl || new URL(r.payUrl).origin !== 'https://test-payment.momo.vn')
        fail(409, 'Chưa tạo được liên kết MoMo.');
      return r.payUrl;
    },
    callback(d) {
      verify(
        signature(
          d,
          'amount extraData message orderId orderInfo orderType partnerCode payType requestId responseTime resultCode transId',
        ),
        d.signature,
      );
      if (d.requestId !== d.orderId) fail(400, 'Sai mã yêu cầu.');
      return parse(d);
    },
    async query(a) {
      return parse(
        await send('query', { requestId: reference(), orderId: a.id }, 'orderId partnerCode requestId'),
      );
    },
    async refund(a, ip, r) {
      const result = await send(
        'refund',
        {
          requestId: r.id,
          orderId: r.id,
          amount: r.amount,
          transId: a.providerRef,
          description: 'Hoan don ' + a.id,
        },
        'amount description orderId partnerCode requestId transId',
      );
      return {
        ok: result.resultCode === 0 && Number(result.amount) === r.amount && Boolean(result.transId),
        ref: String(result.transId),
      };
    },
  };
}
export function gateway(method) {
  if (!methods().includes(method) || method === 'COD') fail(400, 'Cổng thanh toán chưa được cấu hình.');
  return method === 'VNPAY' ? vnpay() : momo();
}
export { reference };
