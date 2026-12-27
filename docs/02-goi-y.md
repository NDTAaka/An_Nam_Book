# Gợi ý cá nhân hóa

`api/src/suggestions.js` lấy người dùng từ phiên hợp lệ. `api/src/research.js` đọc ảnh chụp nhất quán từ Product, Category, Publisher, Event, Order, OrderItem và History. FastAPI nhận mã hồ sơ thay cho tên, email, số điện thoại. Mô hình `ans-sparse-2` ở `ai/intelligence.py`.

## Tính điểm

1. Chuẩn hóa Unicode NFC, chuyển chữ thường, tách từ, bỏ từ dừng tiếng Việt. TF-IDF unigram và bigram từng trường, ghép các khối sau khi nhân căn bậc hai trọng số, chuẩn hóa L2. Tên 1,4, tác giả 2, danh mục 2, mô tả 1, từ khóa 1,6, nhà xuất bản 0,6, tóm tắt 1,3.
2. Tín hiệu xem, thích, thêm giỏ, mua có trọng số mặc định 1, 3, 4, 5. Hệ số thời gian bằng 2 mũ (−tuổi theo ngày / 45). Chia cho thứ tự lần tương tác từ mới đến cũ, tối đa 5 lần, yêu thích tối đa một. Bỏ thích và xóa khỏi giỏ triệt tiêu hành vi tương ứng cũ. Đánh giá đến 2 sao loại sách khỏi hồ sơ dương. Mua chỉ học từ đơn hoàn thành đã trả tiền. Tín hiệu gần đây được tăng trọng số khi phục vụ.
3. Với véc-tơ sở thích v và ma trận sách × đặc trưng X, điểm nội dung là X(Xᵀv). Điểm cộng tác dùng cùng phép tính cho ma trận thưa sách × hồ sơ chuẩn hóa theo hàng, trừ đóng góp đường chéo. Tránh tạo ma trận toàn bộ cặp sách. Độ phổ biến dùng tổng tín hiệu có trọng số theo sách. Kệ thịnh hành tính riêng trong 1, 7 hoặc 30 ngày từ lượt tương tác, bán thành công và đánh giá.
4. Chia từng điểm không âm cho giá trị lớn nhất còn hợp lệ. Mặc định kết hợp 0,40 nội dung + 0,40 cộng tác + 0,20 phổ biến. Không có lịch sử ưu tiên phổ biến. Một hoặc hai đầu sách dùng 0,70 / 0,10 / 0,20. Phân bổ lại khi thiếu nguồn, chuyển trọng số cộng tác sang nội dung cho sách chưa có tín hiệu. Giảm điểm khi lặp tác giả hoặc danh mục bằng mẫu số 1 + 0,35 × số sách cùng tác giả + 0,18 × số sách cùng danh mục đã chọn.
5. Lọc lại tại PostgreSQL để tránh sách ẩn, đã xóa, hết hàng, đã đặt hoặc trong giỏ. Trả tối đa 5 cuốn mỗi kệ. Lý do gắn với nguồn điểm lớn nhất. Chỉ bản xem trước Admin có điểm thành phần. Chưa dùng ALS hoặc học nhân tử ẩn.

## Phục vụ

Các GET dưới `/api/recommendations/` gồm `personalized`, `similar/:bookId`, `author/:bookId`, `trending?days=7`, `frequently-bought-together?bookId=...`, `recently-viewed`, `discover`, `cart`, `purchases`. Trả items, position, reason, recommendationId khi được theo dõi, algorithm, version, cached và degraded.

Redis lưu tín hiệu mới nhất 30 phút, danh sách 120 giây và thịnh hành 60 giây. Khóa phụ thuộc phiên bản danh mục, phiên bản mô hình và hoạt động mới. Nếu Redis gián đoạn, đọc trực tiếp PostgreSQL. Nếu FastAPI không trả lời và không có cache, dùng xu hướng rồi bổ sung sách còn bán cho kệ cá nhân hóa. Lưu sự cố ở ResearchRun. Các kệ không có bằng chứng mua cùng hoặc cùng tác giả có thể rỗng.

Xem thử tài khoản tại `/admin/recommendations`. Tại `/admin/ai-evaluation` huấn luyện, xem lịch sử và kích hoạt phiên bản. Nếu chưa kích hoạt, API xây mô hình theo nhu cầu. Sau khi đổi danh mục, phiên bản đã kích hoạt cần huấn luyện lại để học nội dung mới.

## Kiểm thử

`python -m unittest test_ranker test_intelligence` trong container AI đã qua 7 bài, gồm thay đổi sở thích theo phiên, giảm tín hiệu, loại dữ liệu tương lai và đồng điểm. `scripts/research-check.mjs` xác nhận cache, mất kết nối tới AI, ngắt Redis trong tiến trình thử, kích hoạt và khôi phục. Xem [kết quả thực nghiệm](04-danh-gia.md) và [hướng dẫn chạy](../PROJECT_PROGRESS.md).
