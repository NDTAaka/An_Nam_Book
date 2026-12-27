# Đánh giá mô hình và thử nghiệm A/B

## Tác vụ và phiên bản

Tại `/admin/ai-evaluation`, GET `/api/admin/ai-evaluation` đọc 35 tác vụ gần nhất, mô hình đang dùng và tình trạng FastAPI. POST cùng đường dẫn với kind bằng train hoặc evaluate. Khi huấn luyện, blend chứa ba trọng số không âm có tổng 1, weights chứa trọng số tín hiệu. Khi đánh giá cần from, to. POST `/api/admin/ai-evaluation/:id/activate` kích hoạt hoặc quay lại một phiên bản đã xử lý.

ResearchRun là hàng đợi PostgreSQL. Chỉ mục duy nhất ngăn hai tác vụ cùng loại đang chạy hoặc chờ. Worker trong API nhận việc bằng cập nhật có điều kiện, kiểm tra định kỳ 10 giây, đánh dấu gián đoạn sau 10 phút. TRAIN_INTERVAL_HOURS mặc định 0. Mỗi bản huấn luyện lưu đầu vào nén gzip. Python giữ tối đa bốn mô hình trong bộ nhớ. Khi nạp lại, dựng từ dữ liệu nén. Kích hoạt kiểm tra số sách, đặc trưng và phiên bản thuật toán trước khi đổi cờ active trong transaction. Chưa có ngưỡng chất lượng tự động. Quản trị viên cần xem kết quả đối chiếu trước khi kích hoạt.

## Quy trình ngoại tuyến

Huấn luyện trước đầu kỳ. Nửa đầu kỳ dùng chọn trọng số theo NDCG@10. Dựng lại mô hình đến giữa kỳ, chấm một lần trên nửa sau. Sách và tương tác phải xuất hiện trước mốc huấn luyện. Mục tiêu là đầu sách mới trong đơn hoàn thành đã trả tiền, có trong danh mục tại mốc cắt. Bỏ khách không còn mục tiêu sau khi loại mua lặp. Tất cả phương pháp dùng cùng tập. Nhóm lạnh chưa có lịch sử. Hai phương pháp đơn lẻ không có hồ sơ có thể trả rỗng.

- Precision@K bằng số sách đúng chia K. Recall@K chia cho số sách đích. Hit Rate là tỷ lệ người có ít nhất một sách đúng.
- DCG cộng 1/log₂(vị trí + 1) cho mỗi vị trí đúng. NDCG chia cho DCG lý tưởng. AP cộng precision ở từng vị trí đúng, chia cho min(K, số sách đích). MAP lấy trung bình AP.
- Độ phủ là tỷ lệ đầu sách từng xuất hiện. Đa dạng là trung bình một trừ cosine giữa các cặp trong danh sách. Thời gian tính điểm gồm bước chuẩn bị chung, không gồm HTTP. Từng điểm số được tính trung bình theo người.
- Thử nghiệm ngoại tuyến đánh giá công thức và bộ trọng số trên dữ liệu dựng lại theo thời gian. Kết quả không tự gắn chứng nhận chất lượng cho một phiên bản đang phục vụ. Cửa hàng chưa có lịch sử đầy đủ của văn bản, trạng thái hiển thị và mọi thay đổi thanh toán. Mô phỏng lại dữ liệu cũ dùng siêu dữ liệu và trạng thái đơn hiện tại, thời điểm hoàn tất từ History nếu có, nếu thiếu dùng ngày tạo.

## Bộ dữ liệu mô phỏng 1701

Chạy `scripts/experiment.mjs` trong môi trường [hướng dẫn](../PROJECT_PROGRESS.md). Kỳ xác thực và kiểm thử từ 01/09 đến hết 16/12/2026. Tập xác thực có 726 người. NDCG@10 của các bộ 40/40/20, 60/20/20, 30/50/20 và 30/30/40 lần lượt là 0,03415, 0,04693, 0,02648 và 0,04442. Chọn 60/20/20 cho kiểm thử. Giữ 40/40/20 làm mặc định của ứng dụng.

| Phương pháp | P@10 | R@10 | NDCG@10 | Hit@10 | MAP@10 | Độ phủ | Đa dạng | ms |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Phổ biến | 0.0164 | 0.0582 | 0.0383 | 0.1553 | 0.0204 | 0.0130 | 0.9504 | 0.7181 |
| Nội dung | 0.0110 | 0.0436 | 0.0263 | 0.1005 | 0.0140 | 1.0000 | 0.4496 | 0.6951 |
| Cộng tác | 0.0062 | 0.0242 | 0.0133 | 0.0593 | 0.0063 | 0.9860 | 0.7273 | 0.6720 |
| Kết hợp | 0.0213 | 0.0809 | 0.0522 | 0.1973 | 0.0289 | 0.9870 | 0.7309 | 1.6084 |

1.333 người trong tập kiểm thử, gồm 191 khách lạnh. Riêng nhóm lạnh, NDCG@10 là 0,0525 với phổ biến và 0,0521 với kết hợp. [Bảng đủ chỉ số tại 5 và 10 vị trí](ket-qua-mo-phong.csv) là kết quả chạy mô phỏng, không phải kết luận cho độc giả thực. Mô hình toàn dữ liệu có 1.000 sách, 2.000 hồ sơ, 49.949 tín hiệu đầu vào và 2.475 đặc trưng. Thời gian xử lý lần huấn luyện này 1.132 ms.

## A/B trực tuyến

GET và POST `/api/admin/experiments`, POST `/api/admin/experiments/:id/stop`. Mã băm của thử nghiệm và tài khoản hoặc khách ẩn danh quyết định nhánh. A dùng xu hướng 30 ngày hoặc nội dung, B dùng Hybrid. Chỉ kệ personalized được chia nhóm. Gợi ý dự phòng khi dịch vụ lỗi không được gán nhánh. Tránh đổi mô hình giữa thử nghiệm.

Mẫu gồm người có thẻ thực sự hiển thị trong kỳ. CTR dùng thẻ có nhấp chia cho thẻ hiển thị. Tỷ lệ thêm giỏ và mua dùng người thực hiện chia cho mẫu. Cùng sách, cùng phiên, sau nhấp tối đa 24 giờ. Một đơn hoàn thành đã trả tiền được gán toàn bộ tiền sách cho nhấp hợp lệ cuối cùng. RPU chia cho số người đã tiếp xúc. Khoảng Wilson 95% áp dụng cho tỷ lệ người mua. Một lần phát lại lô thử vẫn cho đúng một hiển thị và một nhấp. Kịch bản QA đã thêm đúng sách vừa nhấp, hoàn tất đơn COD rồi trả hàng. Tiền quy kết khớp báo cáo và phân tích khi hoàn thành, trở về 0 sau trả hàng. Chưa có cỡ mẫu A/B để tuyên bố phương pháp thắng. Trình duyệt đã tải được cả CSV và Excel.
