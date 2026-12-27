# Thanh toán và đối soát

## Phạm vi và cấu hình

`api/src/gateways.js` chỉ dùng máy chủ Sandbox. Khi thiếu cấu hình, trang đặt hàng chỉ hiện COD. Không đưa khóa vào React, Git, ảnh chụp màn hình hay tệp báo cáo.

| Cấu hình | Mục đích |
|---|---|
| PAYMENT_PUBLIC_ORIGIN | Tên miền HTTPS thử nghiệm truy cập được từ cổng, không kèm đường dẫn hay dấu / cuối |
| VNPAY_TMN_CODE, VNPAY_HASH_SECRET | Mã đơn vị và bí mật ký của VNPay Sandbox |
| MOMO_PARTNER_CODE, MOMO_ACCESS_KEY, MOMO_SECRET_KEY | Bộ thông tin đối tác MoMo thử nghiệm |

Đối chiếu [VNPay Pay](https://sandbox.vnpayment.vn/apis/docs/thanh-toan-pay/pay.html) cho tạo giao dịch, Return và IPN, [VNPay QueryDR và Refund](https://sandbox.vnpayment.vn/apis/docs/truy-van-hoan-tien/querydr%26refund.html) cho truy vấn và hoàn. Adapter dùng HMAC-SHA512 và đổi đơn vị tiền VNPay theo hệ số 100.

Đối chiếu [MoMo thanh toán ví](https://developers.momo.vn/v3/docs/payment/api/wallet/onetime/), [truy vấn MoMo](https://developers.momo.vn/v3/docs/payment/api/payment-api/query/) và [hoàn MoMo](https://developers.momo.vn/v3/docs/payment/api/payment-api/refund/). Adapter ký HMAC-SHA256. Các thông số ký, IPN và quyền hoàn phải kiểm tra lại trên tài khoản thử nghiệm đã được cấp quyền.

## API và vòng đời

- GET `/api/payment-methods` trả phương thức đã cấu hình. POST `/api/orders` nhận mã yêu cầu, báo giá, địa chỉ, phương thức và mã giảm giá. Server khóa hàng, kiểm tra lại giá, tồn, voucher, ghi chi tiết đơn và trừ kho một lần. Mã yêu cầu duy nhất theo người mua.
- Trigger order_ledger đồng bộ Payment với Order. Đơn COD ghi giao dịch khi xác nhận thu hoặc hoàn. Với đơn cũ chỉ tạo dòng tổng hợp, không suy đoán ngày thanh toán bị thiếu.
- POST `/api/payments/:id/start` dùng UUID đơn, tạo PaymentAttempt riêng. Đơn trực tuyến giữ hàng tối đa 15 phút. Khi mất kết nối sau khi gửi, trạng thái processing yêu cầu đối soát trước khi thử lại. Đã thất bại có thể thử với mã khác trong thời hạn giữ kho.
- GET `/api/payments/return/:method` chỉ chuyển đến `/giao-dich/:id`. Trình duyệt đọc lại trạng thái của đơn thuộc tài khoản. GET `/api/payments/ipn/VNPAY` và POST `/api/payments/ipn/MOMO` xác minh chữ ký, mã, phương thức, số tiền. POST `/api/payments/:id/query` kiểm tra trực tiếp qua adapter.
- Khi xử lý kết quả, khóa dòng Order, lưu dấu phản hồi trong PaymentCallbackLog. PaymentTransaction lưu khoản thu, hoàn hoặc khoản cần đối soát. PaymentStatusHistory lưu trạng thái. Chữ ký sai không được ghi nhận như phản hồi hợp lệ. Khóa duy nhất và kiểm tra trạng thái chặn ghi thu trùng.
- Tác vụ kiểm tra hết hạn mỗi 30 giây. Hủy đơn đủ điều kiện hoàn kho trong cùng giao dịch. Khoản báo thành công sau khi hết hạn hoặc đã có khoản thu được đưa vào diện đối soát, không mở lại đơn.
- `/admin/payments` dùng GET `/api/admin/payments` với from, to, q, status, review, page và size. GET `/api/admin/payments/:id` hiển thị lịch sử và các lần thử. POST cùng đường dẫn có đuôi `/query` hoặc `/refund`. Hoàn tiền trực tuyến sau hủy hoặc trả, cần số tiền, lý do và số tiền đã hoàn mà Admin vừa xem. Có thể hoàn từng phần. Yêu cầu chưa có kết quả được giữ chờ, không tự gửi lại.
- KPI giao dịch tính theo mỗi đơn tạo trong kỳ. Thực thu bao gồm phí vận chuyển và trừ tiền đã hoàn. Báo cáo bán sách chỉ tính đơn hoàn thành và dùng tiền hàng đã trừ ưu đãi. Đơn hủy đang đợi hoàn vẫn cần đối soát dòng tiền.

## Kiểm thử và giới hạn

Chạy `scripts/payment-check.mjs` với database mới đúng mẫu bookstore_test_<số> đã migrate và seed QA. Script tự sinh bí mật, mô phỏng phản hồi, chặn HTTP đi tới cổng thật. Đã thử chữ ký sai, số tiền sai, từ chối Admin tự đánh dấu online đã trả, thất bại và thử lại, hai IPN đồng thời, phản hồi lệch thứ tự, hết hạn, thành công muộn, truy vấn MoMo, hoàn một phần, gửi lại với số tiền cũ và hoàn hết. Đã thử COD qua Playwright và kiểm tra hoàn kho, doanh thu qua PostgreSQL.

Cả sáu biến Sandbox còn thiếu khi kiểm tra local. Chưa xác minh chuyển hướng và callback qua Internet, chữ ký phản hồi thực, quyền hoàn, xử lý khi cổng treo lâu hoặc quy trình giải ngân khoản thu muộn. Cần đối soát với nhà cung cấp trước khi xử lý thủ công các khoản chưa rõ kết quả. Chưa có nút tự đóng ngoại lệ này. Không dùng để thu hoặc hoàn tiền thật.
