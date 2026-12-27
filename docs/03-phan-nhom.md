# Phân nhóm RFM và K-Means

Mở `/admin/customer-segments`, chọn kỳ và bấm **Cập nhật phân nhóm**. `POST /api/admin/customer-segments` nhận from và to. `GET` cùng địa chỉ nhận segment, page và size. API lưu kỳ, phiên bản, luật, đường cong và thống kê trong ResearchRun. SegmentMember lưu kết quả gần nhất của mỗi khách, gồm điểm, cụm và mã lần tính. Chỉ giữ tổng hợp của các lần cũ.

## Chỉ số RFM

`api/src/segments.js` lấy tài khoản khách đã tồn tại trước cuối kỳ. Chỉ nhận đơn hiện ở trạng thái completed và paid. R tính theo ngày lịch Việt Nam giữa ngày cuối đã quan sát và ngày đặt đơn hợp lệ gần nhất. F là số đơn hợp lệ trong kỳ. M là tổng tiền sách sau ưu đãi, trừ phí vận chuyển thực trả. Hệ thống chỉ hoàn tiền sau khi hủy hoặc trả đơn nên đơn đảo giao dịch bị loại toàn bộ. Khách chưa từng mua và khách không mua trong kỳ có nhóm riêng, không dự huấn luyện.

`ai/segments.py` xếp hạng trung bình khi bằng nhau, đảo dấu R, tính điểm bằng trần của 5 × (hạng − 0,5) / N, giới hạn từ 1 đến 5. Khi tất cả bằng nhau, điểm là 3. Luật khớp đầu tiên thắng. `RFM_RULES` nhận mảng JSON gồm các hàng [mã, R nhỏ nhất, R lớn nhất, F nhỏ nhất, F lớn nhất, M nhỏ nhất, M lớn nhất]. Dùng đủ các miền và mã sau khi tùy chỉnh.

| Mã | R | F | M |
|---|---|---|---|
| champions | 4–5 | 4–5 | 4–5 |
| loyal | 3–5 | 4–5 | 1–5 |
| potential | 4–5 | 2–3 | 1–5 |
| new | 5 | 1 | 1–5 |
| promising | 4 | 1 | 1–5 |
| attention | 3 | 1–3 | 1–5 |
| cannot_lose | 1–2 | 4–5 | 4–5 |
| risk | 1–2 | 3–5 | 1–5 |
| hibernating | 2 | 1–2 | 1–5 |
| lost | 1 | 1–2 | 1–5 |

## Phân cụm và ứng dụng

Chặn ngoại lệ tại phân vị 99% từng biến, dùng log1p và StandardScaler trên giá trị RFM thô. Chạy K-Means 10 lần khởi tạo mỗi K từ 2 đến giá trị nhỏ nhất của 8, N−1 và số điểm khác nhau. Seed 1701. Vẽ Elbow bằng inertia, chọn Silhouette trung bình cao nhất trên tối đa 2.000 mẫu. Thiếu dữ liệu thì không gán cụm. Mã cụm chỉ có nghĩa trong cùng lần tính.

Biểu đồ phân tán và bản đồ nhiệt lấy tối đa 5.000 hồ sơ có mua trong nhóm. Bảng so sánh cơ cấu RFM của từng cụm. Chọn nhóm để xem AOV, sách yêu thích hiện tại, thể loại mua trong kỳ và bản nháp ưu đãi. Không có thao tác gửi thông báo.

## Kết quả chạy mô phỏng

`node scripts/segment-check.mjs` kiểm tra kỳ 17/12/2025 đến 16/12/2026 trong database mô phỏng riêng. 2.000 khách, 49 chưa mua, 1.951 đủ điều kiện. Nhóm nổi bật 334, trung thành 278, có nguy cơ 159 và cần giữ 139. K = 2 có Silhouette 0,3620 và inertia 3.314,80. K từ 3 đến 8 lần lượt có Silhouette 0,2821, 0,2987, 0,2806, 0,2832, 0,2921 và 0,2840. Chưa có bằng chứng về hiệu quả chiến dịch. Playwright đã thử lọc nhóm và xem trước ở ba kích thước màn hình.
