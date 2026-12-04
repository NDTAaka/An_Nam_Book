# Kịch bản bảo vệ trong 8 phút

Dựng Compose và seed đầy đủ theo README trước buổi bảo vệ. Dùng hai hồ sơ trình duyệt hoặc đăng xuất giữa các tài khoản. Mật khẩu của các tài khoản demo nằm trong `.env`.

| Phút | Thao tác và điều cần giải thích |
| --- | --- |
| 0–1 | Mở trang chủ trong cửa sổ riêng tư, cuộn đến **Gợi ý cho bạn** rồi nhấp một thẻ. Dòng giải thích cho biết số phiên mua 30 ngày. Chỉ khi thẻ vào vùng nhìn mới phát sinh impression. |
| 1–2 | Đăng nhập `ban0@demo.test` (An), mở trang chủ. Đọc lý do ở một thẻ. Hồ sơ mô phỏng của An tập trung vào văn học. Trình bày hồ sơ là tổng các vector sách có trọng số. |
| 2–3 | Chuyển sang `ban1@demo.test` (Minh). Đối chiếu một thẻ công nghệ và mã sách nguồn trong lời giải thích. Dữ liệu mô phỏng có sở thích chủ đạo và một phần lựa chọn ngẫu nhiên. |
| 3–5 | Dùng `ban2@demo.test`, tìm “Mùa gió qua phố”, mở S001, thêm 2 cuốn vào giỏ và tải lại. Kiểm tra 160.000 đồng trên seed ban đầu. Nhập địa chỉ, xác nhận COD và mở đơn từ lịch sử. Đơn lưu tên và giá lúc mua. |
| 5–6 | Đăng nhập `admin@demo.test`, vào **Quản lý đơn**, đối chiếu mã đơn và xác nhận. Vào **Quản lý sách** xem tồn S001. Đơn chờ xác nhận mới được hủy. |
| 6–7 | Mở **Báo cáo**, chọn khoảng chứa thời gian demo theo giờ Việt Nam. So sánh eventId, sessionId và orderId mới nhất với chi tiết đơn. Một đơn nhiều dòng có đúng một purchase. Giải thích CTR gộp nhiều click trên cùng impression. |
| 7–8 | Mở CSV đánh giá đã chạy. Nêu seed, 54 người đủ điều kiện, cutoff và hai chỉ số. Phân biệt bản tham chiếu JS với CSV do scikit-learn trả về. Dữ liệu giả lập theo chủ đề và nhiều sách cùng mô tả có thể làm kết quả khác cửa hàng thật. |

Để trình diễn mất dịch vụ, tại thư mục gốc chạy `docker compose stop ai`, mở một trang chi tiết khi đang đăng nhập để tăng phiên bản lịch sử rồi quay về trang chủ. Gợi ý dự phòng hiển thị số phiên mua. Giỏ và đặt COD tiếp tục đi qua Node và PostgreSQL. Khởi động lại bằng `docker compose start ai`. Thực hiện tương tự với `redis` để thử bỏ qua cache.
