# Hành vi khách hàng

React gửi sự kiện qua `web/src/tracking.js`. Express lấy tài khoản từ cookie HttpOnly và nhận diện khách vãng lai bằng mã băm của cookie visitor. PostgreSQL lưu `Visitor`, `Event` và `Suggestion`. Redis giữ báo cáo tối đa 60 giây theo khoảng ngày, bộ lọc và phiên bản dữ liệu.

## Quy ước sự kiện

Tên nội bộ giữ tương thích với dữ liệu hiện có. Mã sự kiện là khóa chính `Event.id`, mã sách là `productId`, thời điểm là `at`. `orderId` duy nhất cho sự kiện mua, `linkedOrderId` dùng cho các thay đổi sau đó.

| Nhóm | Tên trong Event.type | Nguồn xác nhận |
|---|---|---|
| Phiên, trang, xem sách, xem danh mục | session_start, visit, view_product, view_category | Máy chủ mở phiên, React ghi lượt xem |
| Tìm, chọn kết quả, lọc | search, search_click, filter_product | React và API tìm sách |
| Giỏ, yêu thích, đánh giá | add_to_cart, remove_cart, update_cart_quantity, favorite, remove_favorite, rate_product | Giao dịch nghiệp vụ |
| Thanh toán, mua, hủy, hoàn | checkout, payment_started, payment_success, payment_failed, purchase, cancel_order, refund | Trình duyệt chỉ báo bắt đầu checkout, backend xác nhận các bước còn lại |
| Gợi ý | impression, click | Thẻ hiện ít nhất 25% trong vùng nhìn thấy, nhấp liên kết với thẻ cùng sách và phiên |

`POST /api/events/batch` nhận tối đa 20 sự kiện, kiểm tra từng phần tử, trả mã bị từ chối. Khi mất kết nối, hàng đợi trong bộ nhớ giữ tối đa 200 mục, thử lại tăng dần đến 30 giây, gửi keepalive khi rời trang. Tải lại hoặc đóng tab khi mất mạng lâu có thể mất phần chưa gửi. Máy chủ khóa phiên khi ghi, bỏ mã đã xử lý, giới hạn tìm trùng trong 10 giây. Mã thêm giỏ được băm và giữ riêng 7 ngày trong `CartRequest`.

`PUT /api/privacy` nhận `{"enabled":false}`. Tắt tại chân trang hoặc dùng GPC. Không theo dõi quản trị viên, loại từ khóa giống email, số điện thoại dài, OTP và token. Mặc định bật với khách thông thường. Dọn sự kiện sau `ANALYTICS_RETENTION_DAYS` ngày (400), kiểm tra mỗi ngày. Thay đổi lựa chọn ngăn ghi mới. Lịch sử đã lưu và bản huấn luyện cũ cần chính sách xóa riêng nếu có yêu cầu xóa cá nhân.

## Đọc báo cáo

Mở `/admin/analytics` hoặc gọi `GET /api/admin/behavior?from=2026-09-01&to=2026-12-16`. Ngày tính theo Việt Nam, tối đa 366 ngày. Kỳ trước liền kề và dài bằng kỳ hiện tại. Lọc phiên theo `device`, `book`, `category`, `segment` hiện tại. Phân tích cả hành trình của phiên đã chọn.

- Phễu đếm phiên có sự kiện trong kỳ, xem sách, thêm giỏ sau xem, bắt đầu thanh toán sau thêm và đặt thành công sau thanh toán. Cùng phiên, đúng thứ tự. Sau 30 phút bất hoạt hoặc đăng nhập lại, phiên thay đổi. Mỗi bước chia cho bước liền trước. Tỷ lệ hoàn tất chia cho bước đầu.
- Chuyển đổi toàn trang đếm phiên có đơn hợp lệ dù thiếu bước. Loại đơn bị hủy và trả. Bỏ giỏ hoặc bỏ thanh toán khi không có đơn hợp lệ tiếp theo trong phiên. Thời lượng là khoảng cách giữa sự kiện đầu và cuối.
- Tiền sách bằng tổng thanh toán trừ phí vận chuyển thực trả. AOV chia cho số đơn hoàn thành đã trả tiền có theo dõi. Doanh thu mỗi khách chia cho người hoạt động. Tổng này có thể khác báo cáo bán hàng khi khách tắt phân tích.
- Sách xem nhiều nhưng ít đơn có lượt xem từ phân vị 75 trở lên và tỷ số đơn trên lượt xem thấp hơn tỷ số chung. Bảng bỏ lại theo sách loại lần thêm đã có thao tác xóa hoặc đơn chứa sách đó sau lần thêm trong cùng phiên.
- Cohort theo tháng đầu có sự kiện còn lưu. Duy trì bằng số người trở lại trong tháng chia cho số người tháng đầu trong bộ lọc. Biên tháng không trọn vẹn cần được chú thích. Mua lại tính theo người có ít nhất hai đơn hợp lệ trong kỳ.

## Kiểm thử

`scripts/research-check.mjs` đã kiểm tra quyền khách, sự kiện trùng, từ chối tự báo đã thanh toán, quyền riêng tư và thêm giỏ khi tắt theo dõi. `qa/journey.mjs` xác nhận tìm kiếm và đặt COD qua trình duyệt. `scripts/experiment.mjs` trên dữ liệu mô phỏng có phễu 9.929 → 9.928 → 7.314 → 4.780 → 4.394 phiên trong kỳ trên. Dữ liệu sinh theo mẫu hành trình nên tỷ lệ này chỉ dùng để kiểm tra phép tính.
