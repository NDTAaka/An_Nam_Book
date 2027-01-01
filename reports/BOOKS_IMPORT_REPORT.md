# An Nam Book · Đối chiếu kho sách FAHASA ngày 01/01/2027

[Cửa hàng](http://127.0.0.1:5173/) · [Toàn bộ danh mục](http://127.0.0.1:5173/danh-muc-sach) · [Quản lý sách](http://127.0.0.1:5173/admin/books?source=FAHASA&status=visible) · [Sách cần duyệt](http://127.0.0.1:5173/admin/books?source=FAHASA&missing=review)

## Kết quả chính

Đã đưa **1.000 sách thật** lên cửa hàng local. Trước khi chạy, PostgreSQL đã có đủ 1.000 bản nháp FAHASA chưa có giá và tồn kho. Trình nhập nhận diện đúng từng bản, giữ ID, slug và ảnh đã lưu. Giao diện cũ chủ yếu lấy sản phẩm từ API, nhưng kho đang bán là 200 sách mẫu từ seed và có chỗ gợi ý tên sách cố định. Đã bỏ tên cố định và ẩn đúng 200 sản phẩm mang nguồn DEMO. Chúng vẫn còn trong quản trị và các quan hệ lịch sử.

| Chỉ tiêu | Kết quả |
| --- | ---: |
| Dòng JSON / CSV đối chiếu | 1.000 / 1.000 |
| Mã nguồn duy nhất / trùng | 1.000 / 0 |
| Tổng sản phẩm trước / sau | 1.200 / 1.200 |
| Sản phẩm đang bán trước / sau | 200 / 1.000 |
| FAHASA tạo mới / cập nhật giá lần đầu | 0 / 1.000 |
| Trùng với sách khác nguồn / xung đột | 0 / 0 |
| Có giá bán / thiếu giá bán / sai giá bán | 1.000 / 0 / 0 |
| Có giá bìa / giá bìa null / sai giá bìa | 959 / 41 / 0 |
| Giá bán thấp nhất / cao nhất | 6.120 ₫ / 488.000 ₫ |
| Giá trung bình | 77.175,31 ₫ |
| Ảnh hợp lệ / lỗi / thiếu / thừa | 1.000 / 0 / 0 / 0 |
| Ảnh HTTP trả đúng nội dung | 1.000 / 1.000 |
| Tên tác giả sau tách / nhà xuất bản / nhà cung cấp | 1.109 / 70 / 49 |

**Tồn kho thử nghiệm** lấy cố định 10 cuốn mỗi đầu sách chưa có tồn từ `scripts/books-local.json`. Cả 1.000 bản nháp đều có tồn null. Mỗi điều chỉnh được ghi trong Movement. Giữ nguyên giá trị đã có, kể cả số 0. Cần nhập tồn thực trước khi sử dụng để kinh doanh. Không suy ra tồn từ website nguồn.

## Dữ liệu, ảnh và cấu trúc

- Giải mã UTF-8 nghiêm ngặt. Đối chiếu 12 trường bằng sourceId, chuẩn hóa xuống dòng khi so sánh. Không trùng nhan đề đã chuẩn hóa, URL sách, mã ảnh, đường dẫn hoặc SHA-256 ảnh. Không thiếu nhan đề, tác giả, mô tả, nhà xuất bản hay nhà cung cấp.
- Chỉ đọc JSON làm dữ liệu đầu vào. Giữ nguyên bản nguồn trong ProductOrigin.payload, gồm cả sourceUrl, sourceCoverUrl và viocrImageId. Product lưu name, author, description, price và listPrice. Tác giả, nhà xuất bản, nhà cung cấp và danh mục liên kết bằng khóa ngoại. Giá là số nguyên VND. Không bổ sung ISBN, năm phát hành, số trang hay giá vốn khi thiếu dữ liệu.
- PostgreSQL 16.16 trên Compose local, Prisma 6.19. Cả 14 migration đã áp dụng. Cấu trúc sẵn có hỗ trợ listPrice null, khóa duy nhất (source, sourceId), slug duy nhất, chỉ mục danh mục, hiển thị, giá và tìm kiếm không dấu. Không cần migration mới. Slug mới ghép nhan đề không dấu và mã nguồn.
- Đọc và giải mã 997 JPEG và 3 PNG, cùng kích thước 600 × 600 px, tổng 219.534.485 byte. Kiểm tra chữ hoa thường, đuôi, kiểu MIME, thư mục thật, mã và hàm băm. Đường dẫn bìa trong nguồn chỉ dùng lúc nhập và kiểm tra. ProductImage lưu BYTEA trong volume PostgreSQL. URL tương đối `/api/books/:id/cover` dùng được qua proxy của Vite, không cần tải ảnh ngoài hoặc phục vụ cây Data. API trả ETag, kiểm tra quyền xem sách. Không có liên kết hỏng sau khi dựng lại container.
- Thư mục thực tế có Apache-2.0.txt và tao_danh_muc.py, thiếu HUONG_DAN.txt và MIT.txt nêu trong mô tả. Script Python tạo bộ dữ liệu kiểu cũ 10 trường, không phân loại chủ đề. Không chạy lại để tránh ghi đè giá. Hai tệp nguồn giữ nguyên SHA-256.

| Tệp | SHA-256 |
| --- | --- |
| books.json | `6081E6F8ADE2030199031029437CAD09D70F835F61700272C7061222A7D2194B` |
| books.csv | `7C2A05788DA96C4514C47E914844DCB786FC0785193DBA5A8671A3456494E4C0` |

## Giao dịch và bảo toàn dữ liệu

Prisma xử lý theo nhóm 50 cuốn trong một giao dịch Serializable có khóa tư vấn. Bất kỳ xung đột nào cũng dừng giao dịch. Mỗi lần nhập tự tạo pg_dump định dạng custom, đọc hết bằng pg_restore trước khi ghi. Nhật ký JSON nằm tại `backups/books/<mốc UTC>-import.json`. Các bản sao lưu dưới đây nằm trong `backups/`, chứa dữ liệu riêng và được loại khỏi Git.

| Mốc UTC của bản sao trước khi chạy | Tạo | Cập nhật FAHASA | Bỏ qua FAHASA | Ẩn DEMO |
| --- | ---: | ---: | ---: | ---: |
| `bookstore-20270101134001600.dump` | 0 | 1000 | 0 | 200 |
| `bookstore-20270101134123759.dump` | 0 | 0 | 1000 | 0 |
| `bookstore-20270101140328414.dump` | 0 | 306 | 694 | 0 |
| `bookstore-20270101140501183.dump` | 0 | 0 | 1000 | 0 |

Sau mỗi đợt nhập, chạy lại với cùng cấu hình đều cho kết quả tạo 0 và cập nhật 0. Đợt cập nhật tiếp theo chỉ hiệu chỉnh danh mục cho 306 mã đã rà soát, lưu riêng với đợt nhập giá. Tổng số sách FAHASA bị tác động tính theo mã duy nhất là 1.000.

- Đã phục hồi thử bản đầu 237.166.648 byte vào `book_qa_202701011340` và bản thứ hai 238.267.651 byte vào `book_qa_202701011341`. SHA-256 lần lượt là `4E86B7883DE752C442FEB0A789DC0BAE3B63C101BDBB7586EC4C558EFC3D1A39` và `1A3F39A46369E87AD17F29E15B7B1F8F1D185E6C78A81191A9A695F8D3711B50`.
- Đối chiếu toàn bộ hàng trước và sau cho 102 tài khoản, 473 đơn, 473 dòng đơn, 473 thanh toán, 5.067 sự kiện, 5 phiên đăng nhập, 100 địa chỉ và 1 lịch sử. Giỏ hàng, yêu thích và đánh giá đều có 0 dòng trước và sau. Nội dung không thay đổi. Cả 1.200 cặp ID và slug khớp. Không có dòng đơn mồ côi.
- Chỉ hoàn tác trên database QA. Lần thử với bản sao trước nhập trả về 1.000 bản nháp, 200 DEMO công khai và giữ nguyên lịch sử. Lệnh hoàn tác kiểm tra phiên bản và chỉ áp dụng cho lần nhập có thay đổi gần nhất. Giữ sản phẩm mới dưới dạng nháp và ghi bù biến động kho. Không xóa đăng nhập hay dùng FLUSHALL. Các database QA được giữ cục bộ, hai máy chủ QA tạm đã dừng.

## Danh mục

Kết hợp nhãn đã rà soát theo mã, quy tắc nhan đề, tác giả và mô tả với TF-IDF của dịch vụ AI. Nhãn gốc không có trong JSON. Các dự đoán yếu được đưa vào **Sách khác** để Admin duyệt. Số liệu sau khi điều chỉnh được đối chiếu với API, bao gồm truy vấn lọc riêng từng nhóm.

| Danh mục | Đang bán |
| --- | ---: |
| Thiếu nhi | 252 |
| Manga và truyện tranh | 73 |
| Ngoại ngữ | 58 |
| Tiểu thuyết | 46 |
| Kinh doanh | 45 |
| Phát triển bản thân | 42 |
| Sách tham khảo | 36 |
| Kỹ năng sống | 36 |
| Văn học Việt Nam | 35 |
| Nuôi dạy con | 35 |
| Tâm lý học | 31 |
| Văn học nước ngoài | 31 |
| Sách khác | 30 |
| Lịch sử | 29 |
| Sức khỏe | 28 |
| Khoa học công nghệ | 28 |
| Triết học | 24 |
| Trinh thám | 21 |
| Đời sống | 20 |
| Tài chính | 14 |
| Kinh tế | 12 |
| Giáo dục | 12 |
| Khoa học viễn tưởng | 12 |
| Nấu ăn - Gia đình | 10 |
| Nghệ thuật | 8 |
| Tiểu sử - Hồi ký | 8 |
| Marketing | 7 |
| Chính trị - Pháp luật | 6 |
| Kinh dị | 6 |
| Công nghệ thông tin | 5 |
| **Tổng** | **1.000** |

## API, giao diện và AI

- Giữ cách chạy npm và Docker Compose, khung trang, logo, màu sắc, họa tiết, phông chữ và banner hiện có. Thẻ sách hiển thị ảnh đúng tỷ lệ, tải lười, có alt và dự phòng khi ảnh hỏng. Nhan đề giới hạn hai dòng. Nội dung mô tả hiển thị bằng văn bản thuần, giữ xuống dòng.
- Sửa trường hợp giá bìa trống hoặc không cao hơn giá bán. API trả discountPercent bằng phần trăm chênh lệch làm tròn, ẩn nếu bằng 0 hoặc không hợp lệ. Ví dụ [Sasaki Và Miyano - Tập 1](http://127.0.0.1:5173/sach/fahasa_262) có giá 59.000 ₫, bìa 69.000 ₫, giảm 14%. [Sách không có giá bìa](http://127.0.0.1:5173/sach/fahasa_465) chỉ hiển thị giá bán.
- Phân trang phía máy chủ, lọc giá, nhóm, tác giả, nhà xuất bản, trạng thái giảm giá, sắp theo giá, mức giảm hoặc ngày mới nhất. Dùng thời điểm thêm vào kho khi thiếu ngày phát hành. Tìm kiếm không dấu, không phân biệt hoa thường. Tìm kiếm theo nội dung mở rộng qua semantic=1. Ô gợi ý chờ 250 ms. Một lần tải danh sách mã yêu thích thay cho truy vấn theo từng thẻ.
- Các kệ sách dùng sản phẩm thực. Khi chưa có đánh dấu nổi bật, chọn nhóm có mức tiết kiệm tiền cao. Chỉ xếp bán chạy theo tổng số lượng trên các đơn đã hoàn tất và đã thanh toán. Chưa có đơn đủ điều kiện cho FAHASA ở database chính. Không thêm lượt mua, lượt xem, bình luận hoặc đánh giá giả.
- Làm mới cache sách và thống kê theo database. Dựng lại chỉ mục công khai và Admin cho 1.000 sách. AI nhận ID, nhan đề, tác giả, danh mục, mô tả, giá, trạng thái và tồn. Chỉ mục công khai có 100.000 đặc trưng, 375.456 phần tử khác 0. Gợi ý nội dung dùng TF-IDF, API kiểm tra ID và trạng thái. Người mới được gợi ý từ kho đang bán.

## Kiểm thử đã chạy

| Hạng mục | Kết quả |
| --- | --- |
| Hạ tầng | Compose dựng và chạy 5 dịch vụ. PostgreSQL, Redis, AI, API sẵn sàng. Prisma validate và migrate status đạt. Web trả HTTP 200 qua cổng 5173. |
| Nhập, nhập lại và đối chiếu | books:check, books:import và books:verify đạt. Trên QA trắng có 14 migration, nhập mới 1.000 sách, 0 bản trùng. |
| Khôi phục liên tiếp trên QA | Đã xử lý việc trigger PostgreSQL tự cập nhật updatedAt. Trên book_qa_202701011407, lần đầu trả lại 306 danh mục, nội dung Product (trừ updatedAt) và ProductOrigin khớp bản trước chỉnh. Lần kế tiếp trả đúng 1.000 nháp không giá, không tồn và 200 DEMO công khai. |
| API bán hàng | 20 trang × 50, đủ 1.000 mã và slug. Đối chiếu số lượng 30 nhóm. Thử bộ lọc 35.000–90.000 ₫ theo cả hai chiều, 959 cuốn giảm giá, gợi ý không dấu, tác giả, nhà xuất bản, chi tiết và 5 sách liên quan hợp lệ. |
| Ảnh và giới hạn truy cập | 1.000 GET HTTP 200 khớp MIME, ETag, SHA-256 và tệp gốc. Các đường dẫn thử đến CSV, JSON, .env và JSON qua /@fs trả 403 hoặc 404. |
| API trên QA | Yêu thích, thêm, tăng, giảm, xóa, từ chối vượt tồn, giữ giá OrderItem sau thay giá, không nhân đôi đơn khi gửi lại, hủy và hoàn tồn đều đạt. |
| Thanh toán COD thử trên QA | Gửi giá 1 ₫ từ client, máy chủ dùng 2 × 59.000 ₫, trừ mã 10% là 11.800 ₫, phí giao 0 ₫, thu 106.200 ₫. Không gửi email hay gọi thanh toán thật. |
| Admin trên QA | Khách nhận 401, tài khoản khách hàng nhận 403 khi gọi quản trị. Kiểm tra số liệu 1.200 tổng, 1.000 đang bán, tìm kiếm, phân trang, xem trước, sửa giá, đổi ảnh, bật nổi bật, ẩn và mở lại. |
| AI và Redis | Kiểm tra gợi ý tương tự và hybrid. Trên QA chưa có lịch sử, trả 5 mã hợp lệ, lần gọi tiếp theo đọc cache. |
| Chrome / Playwright | Kiểm tra tại 390, 768 và 1.440 px trên QA. Thử gợi ý, phân trang, xem sách, yêu thích, giỏ, mua ngay, thanh toán, đơn mua và Admin. Đơn COD thử 24.000 ₫ chỉ xuất hiện trên bảng bán chạy sau hoàn tất. Lần chạy cuối không thấy lỗi Console và Network nội bộ. Mở lại trang chủ, danh mục, chi tiết trên cổng 5173 tại 390 và 1.440 px sau chỉnh danh mục. |
| Unit, lint và build | 14/14 Node, 7/7 Python. Oxlint 26 tệp JS/JSX không có lỗi hoặc cảnh báo. Vite build thành công. |

## Vấn đề đã xử lý và giới hạn

- Đã nâng kiểm tra từ 10 lên 12 trường, xử lý chuẩn mã ảnh trong bản nháp cũ, giữ nguyên ID và lịch sử khi chuyển từ DEMO. Đã sửa các trường hợp thiếu nhãn giá, ảnh bìa, hiển thị tên trong đơn, bộ lọc và dự đoán sai như “Kỹ Thuật Ghi Âm” được chuyển sang Nghệ thuật.
- Chưa có nhãn chuẩn để tính độ chính xác phân loại cho toàn bộ kho. Còn 30 cuốn cần duyệt. Các nhóm khác vẫn có thể được hiệu chỉnh. Chưa có dữ liệu tương tác thực đủ để đo chất lượng cá nhân hóa của kho mới. Tồn thử nghiệm không phải số liệu kiểm kê.
- Chỉ thử COD ở QA. Chưa thử gửi email, cổng thanh toán thật, production, tải đồng thời lớn hoặc thiết bị vật lý. Không thay đổi cấu hình bí mật, không commit hay push.
- Bản chạy lint Windows bị chặn khi nạp thư viện native, đã chạy Oxlint trong Docker. Vite báo chỉ thị use client của lucide-react bị bỏ qua và chunk ExcelJS lớn khoảng 939 kB trước nén. npm ci khi dựng image báo 9 cảnh báo phụ thuộc web (2 vừa, 6 cao, 1 nghiêm trọng) và 4 của API (1 vừa, 3 cao). Chưa đánh giá khả năng ảnh hưởng từng gói hoặc nâng phiên bản phụ thuộc.

## Tệp trong mã nguồn

### Đã sửa

- `PROJECT_PROGRESS.md`
- `README.md`
- `ai/catalog.py`
- `ai/main.py`
- `api/src/app.js`
- `api/src/book-index.js`
- `api/src/catalog.js`
- `api/src/discounts.js`
- `api/src/research.js`
- `api/src/search.js`
- `api/src/suggestions.js`
- `package.json`
- `scripts/books-check.mjs`
- `scripts/books-db.mjs`
- `scripts/books-smoke.mjs`
- `scripts/books-source.mjs`
- `scripts/books.mjs`
- `scripts/unit.test.mjs`
- `web/src/App.jsx`
- `web/src/Checkout.jsx`
- `web/src/Favorites.jsx`
- `web/src/Orders.jsx`
- `web/src/Shelves.jsx`
- `web/src/Store.jsx`
- `web/src/admin/Editor.jsx`
- `web/src/admin/Lists.jsx`
- `web/src/style.css`
- `web/src/ui.jsx`

### Đã tạo

- `qa/books-live.mjs`
- `reports/BOOKS_IMPORT_REPORT.md`
- `scripts/books-categories.mjs`
- `scripts/books-http.mjs`
- `scripts/books-local.json`
- `scripts/books-qa.mjs`
- `scripts/books-reviewed.json`

Các dump, log chạy, ảnh chụp và bản cài Playwright cục bộ trong backups/ không thuộc mã nguồn.

## Chạy lại trên PowerShell

Chạy tại thư mục dự án khi Docker Desktop đang bật. Dùng lệnh khởi động bên dưới hoặc `npm.cmd run dev` trong cửa sổ riêng để bật chế độ watch.

```powershell
docker compose --profile app up -d --build --wait
npm.cmd run books:check
npm.cmd run books:import
npm.cmd run books:verify
npm.cmd test
docker compose exec -T ai python -m unittest test_ranker test_intelligence
npm.cmd run build
```

Chỉ khi cần hoàn tác mới chạy riêng `npm.cmd run books:rollback`. Lệnh này tạo bản sao lưu mới rồi khôi phục lần nhập gần nhất có thay đổi. Nếu có chỉnh sửa về sau, script dừng để tránh ghi đè. Không dùng biến BOOKS_TEST_DB khi thao tác trên kho chính. Chi tiết cách kiểm tra không ghi và cách định vị nguồn ở [README](../README.md#kho-sách-fahasa-và-ảnh-trong-postgresql).

