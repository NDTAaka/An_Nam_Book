# An Nam Book · Tiến độ ngày 01/01/2027

## Đưa 1.000 sách FAHASA lên cửa hàng local

[Cửa hàng](http://127.0.0.1:5173/) · [Quản trị kho](http://127.0.0.1:5173/admin/books?source=FAHASA&status=visible) · [Báo cáo và kết quả kiểm thử](reports/BOOKS_IMPORT_REPORT.md)

- Đã đối chiếu 12 trường giữa JSON và CSV. Bổ sung giá và công khai 1.000 bản nháp đã có, giữ ID, slug và ảnh. Có 959 giá bìa và 41 giá bìa trống. Kiểm tra HTTP 1.000 bìa khớp SHA-256. Chạy lại không phát sinh sách hoặc thay đổi giá.
- Giữ tổng 1.200 sản phẩm, ẩn 200 sách DEMO. Đối chiếu bản sao trước nhập, giữ nguyên 102 tài khoản, 473 đơn, 473 dòng đơn, 473 thanh toán và 5.067 sự kiện cùng các liên kết cũ. Cả 14 migration đã có sẵn trên database chính.
- Đồng bộ 30 danh mục, phân trang, tìm kiếm không dấu, bộ lọc, giảm giá, gợi ý, ảnh, yêu thích, đơn mua và Admin. TF-IDF hoạt động cho kho thật. Redis được làm mới theo phạm vi database. Bán chạy chỉ tính đơn hoàn tất đã thanh toán.
- Đã chạy kiểm thử Node, Python, lint và build. Thử chức năng ghi, COD, phân quyền, chỉnh sách và hoàn tác trên bản sao QA tách riêng. Cửa hàng chính không phát sinh giao dịch thử.
- **Cần rà soát trước kinh doanh** gồm tồn thử nghiệm 10 cuốn mỗi đầu sách trong `scripts/books-local.json`, [30 sách chưa đủ căn cứ phân loại](http://127.0.0.1:5173/admin/books?source=FAHASA&missing=review) và các cảnh báo thư viện ghi trong báo cáo.
- Các lệnh hiện hành là `npm.cmd run books:check`, `npm.cmd run books:import`, `npm.cmd run books:verify`. Chỉ chạy `npm.cmd run books:rollback` khi muốn phục hồi lần nhập gần nhất có thay đổi. Xem [quy trình hiện hành](README.md#kho-sách-fahasa-và-ảnh-trong-postgresql).

---

Các ghi chép dưới đây phản ánh trạng thái ở từng mốc trước khi có giá bán.

# An Nam Sách · Tiến độ ngày 27/12/2026

## Nhập kho sách FAHASA

[Quản lý 1.000 bản nháp](http://127.0.0.1:5173/admin/books?source=FAHASA&status=draft) · [Cửa hàng](http://127.0.0.1:5173/) · [Hướng dẫn nhập và duyệt](README.md#kho-sách-fahasa-và-ảnh-trong-postgresql)

Đã dùng PostgreSQL 16, database `bookstore` trong Compose của dự án. Prisma xác nhận 14 migration, trong đó `202612270001_fahasa` đã được chạy thử trên bản khôi phục rồi áp dụng cho database local. Không reset, xóa volume hay sửa giá và kho của dữ liệu thật.

| Đối chiếu | Kết quả |
| --- | --- |
| JSON và CSV UTF-8 | 1.000 dòng khớp 10 trường, không thiếu trường nguồn, không trùng mã hay tên chuẩn hóa |
| Ảnh | 997 JPEG và 3 PNG, 600 × 600 px, 219.534.485 byte (209,36 MiB), không có tệp thừa |
| Liên kết | 1.304 quan hệ với 1.109 tên tác giả sau khi tách, 70 nhà xuất bản, 49 nhà cung cấp |
| Sách mới | 1.000 FAHASA, 1.000 ảnh chính duy nhất, 0 ảnh sai SHA-256, 1.000 bản nháp |
| Sách cũ | Giữ 200 sách DEMO đang công khai, tổng cộng 1.200 sách |
| Dữ liệu cũ | 102 tài khoản, 473 đơn, 473 dòng đơn, 473 thanh toán, 5.050 sự kiện. Không có dòng đơn mất sách hoặc đơn mất người dùng |
| Dung lượng | 249.994.263 byte (238,41 MiB) theo pg_database_size ngay sau khi khởi động lại. Có thể thay đổi khi PostgreSQL ghi thêm dữ liệu |
| Chỉ mục nội dung | 1.000 sách, 100.000 đặc trưng, 372.468 phần tử khác 0. Truy vấn thử trả 30 ứng viên, Admin hiển thị 5 |

### Lưu trữ và vận hành

- Tận dụng Product, Author, Publisher, Category, liên kết nhiều tác giả, stock và Movement. Thêm Supplier, ProductOrigin và ProductImage. Cặp source và sourceId là duy nhất. Một chỉ mục duy nhất có điều kiện giới hạn một ảnh chính trên mỗi sách. Mỗi tệp được đọc thành Buffer và lưu BYTEA, không mã hóa Base64. Giữ nguyên ghi công, mô tả và các trường đối chiếu trong payload riêng.
- Chạy `npm run books:validate`, `books:preview`, `books:import`, `books:verify` theo [README](README.md). 40 transaction, mỗi transaction 25 sách. Lần nhập thứ hai thêm 0 sách. Bản gốc thay đổi sẽ được báo để kiểm tra. Việc chạy lại không thay thế chỉnh sửa thủ công. Import làm mới phiên bản cache sách và thống kê Redis.
- AI dùng TF-IDF unigram và bigram. Điểm phân loại là cosine với 23 mô tả chủ đề, tăng trọng số nhan đề. Chỉ mục tương tự kết hợp văn bản tên và mô tả với 1,4 lần vector tên và tác giả, chuẩn hóa L2, tính tích vô hướng từng truy vấn. Tách chỉ mục Admin và công khai theo database, phạm vi xuất bản và lần cập nhật. Mô hình dựng lại từ PostgreSQL sau khởi động lại. Chỉ mục nội dung và tập đánh giá thật loại DEMO. Đề xuất danh mục chưa được đối chiếu với nhãn chuẩn.
- `GET /api/products?paged=1&page=1&size=20` phân trang phía server, giữ phản hồi mảng cho client cũ. `GET /api/books/:id/cover` trả ảnh và ETag. Khách nhận 404 cho sách và bìa chưa công khai. Hạn chế thông tin nguồn trong API.
- `GET /api/admin/books` có bộ lọc source, status, missing. `GET /api/admin/books/:id/similar` xem trước cosine. `PATCH /api/admin/books/business` điều chỉnh giá và tồn với khóa dòng, nhật ký và transaction. `POST /api/admin/books/hide-demo` yêu cầu xác nhận và kết quả kiểm chứng. `PUT /api/admin/products/:id` lưu và duyệt sách.

### Sao lưu và kiểm thử

Hai tệp dump trong `backups/` được giữ ngoài Git và Docker build. Chỉ người vận hành được phép truy cập.

| Bản sao lưu | Database dùng kiểm tra pg_restore | SHA-256 |
| --- | --- | --- |
| `before_fahasa_20261227075933.dump` | `book_qa_20261227075933` trước các lần thử giao dịch | `4A71C5E0CF8662E054D59FC28D8708B88BB0DD86D3A8E6A93FC569E17D2AA510` |
| `after_fahasa_202612270827.dump` | `book_restore_202612270827` với đủ 1.000 ảnh khớp checksum | `E84C7393081F09EA1D0750E13E8CA680ADAA7C89D78CCE69D48C184645FCC912` |

- `npm run books:verify -- --with-source` đã so từng checksum với nguồn. Sau khi restart db, redis, ai, api, web, xác minh ba container ứng dụng không có thư mục nguồn. Đặt BOOKS_DIR trỏ tới đường dẫn không tồn tại và chạy lại `npm run books:verify` thành công. Không di chuyển hay xóa bộ dữ liệu gốc.
- `node scripts/books-smoke.mjs` kiểm tra phiên Admin local, hai trang kết quả, ảnh thật, 404 cho khách, gợi ý và chặn nguồn qua HTTP. Script dùng tài khoản thử local và hỗ trợ QA_ADMIN_EMAIL, QA_ADMIN_PASSWORD.
- `scripts/books-check.mjs` chạy trong container API chỉ chấp nhận database dạng `book_qa_<số>`. Đã kiểm tra quyền, ẩn demo, rollback lô lỗi, duyệt, ETag 304, tìm kiếm, gợi ý tương tự, yêu thích, giỏ hàng, đặt COD, hủy, hoàn kho và bảo toàn đơn khi ẩn sách. Giá, số tồn và đơn thử chỉ được ghi ở QA.
- Chrome headless với Playwright 1.55.1 trong `qa/books.mjs` dùng cổng QA 33272. Admin hoạt động ở 1.440, 768 và 390 px, xem bìa và gợi ý, chuyển trang, nhập CSV và XLSX, duyệt và đồng bộ giá. Đã kiểm tra trang chủ, sách mới, danh mục, tìm kiếm, chi tiết, giỏ, thanh toán, yêu thích, Đơn mua và chi tiết đơn. Mở được trang bán chạy, chưa xác thực xếp hạng doanh số FAHASA vì không có đơn hoàn thành cho sách mới. Không có lỗi trang hay HTTP nội bộ trong lần chạy cuối. Đã dừng hai container phục vụ giao diện QA.
- Node 10/10, Python 7/7. Bộ integration cũ qua trên database thử riêng sau khi sửa lỗi sách ngừng bán trong giỏ. Prisma validate, migrate status, Oxlint, git diff --check và Vite build qua. Còn cảnh báo kích thước gói ExcelJS tải động.

### Tệp của đợt nhập

| Nhóm | Đường dẫn |
| --- | --- |
| Cấu hình | `.gitignore`, `.dockerignore`, `package.json`, `package-lock.json`, `api/package.json`, `web/package.json`, `web/vite.config.js` |
| Prisma | `api/prisma/schema.prisma`, `api/prisma/migrations/202612270001_fahasa/migration.sql`, `api/prisma/seed.js`, `api/prisma/store.js` |
| Nhập và kiểm tra | `scripts/books.mjs`, `scripts/books-source.mjs`, `scripts/books-db.mjs`, `scripts/books-check.mjs`, `scripts/books-smoke.mjs`, `qa/books.mjs` |
| Backend | Trong `api/src/` có `app.js`, `catalog.js`, `book-business.js`, `book-index.js`, `content.js`, `commerce.js`, `search.js`, `recommend.js`, `suggestions.js`, `research.js`, `evaluation.js`, `experiments.js` |
| AI | `ai/catalog.py`, `ai/main.py` |
| Cửa hàng | Trong `web/src/` có `Store.jsx`, `Shelves.jsx`, `Cart.jsx`, `Checkout.jsx`, `Orders.jsx`, `ui.jsx`, `style.css` |
| Admin | Trong `web/src/admin/` có `Common.jsx`, `Lists.jsx`, `Editor.jsx`, `Order.jsx`, `Insights.jsx`, `BookBusiness.jsx`, `book-business.css` |
| Hướng dẫn | `README.md`, `PROJECT_PROGRESS.md` |

### Cần xác nhận nghiệp vụ

Nguồn thiếu giá bán, giá niêm yết, giá nhập, tồn kho, ISBN và số trang ở cả 1.000 bản ghi. Chưa có danh mục được người quản trị xác nhận. Việc tách tên tác giả dựa trên dấu phân cách có thể cần chỉnh khi gặp tên tổ chức hoặc bút danh. Bìa đã khớp nội dung tệp nhưng chưa kiểm tra thủ công đúng ấn bản hoặc quyền sử dụng. Giữ trạng thái nháp đến khi có giá bán dương, tồn kho xác định và người quản trị duyệt hoặc sửa danh mục. Không có giao dịch thật nào được tạo.

---

# An Nam Sách · Tiến độ ngày 17/12/2026

## Bản chạy và phạm vi

Đã chạy [cửa hàng](http://127.0.0.1:5173/), [Admin](http://127.0.0.1:5173/admin) và [trang thực nghiệm tách biệt](http://127.0.0.1:59782/admin/ai-evaluation). Cổng 59782 do Docker cấp cho phiên thử này. Kiểm tra lại bằng lệnh port bên dưới nếu container được tạo lại. Dùng hồ sơ trình duyệt riêng cho từng môi trường do cookie cùng host dùng chung giữa các cổng.

Ứng dụng giữ React 19, JavaScript, Recharts, Lucide, ExcelJS, Express 5, JWT và cookie HttpOnly, Prisma 6, PostgreSQL, Redis, Python FastAPI, NumPy, SciPy và scikit-learn. Các script npm dùng Compose của dự án. Không triển khai production. Không reset database hay xóa volume. Đơn, hoàn tiền, OTP và chiến dịch thử dùng môi trường QA. Số liệu huấn luyện trong tài liệu lấy từ mô phỏng, không đo hiệu quả kinh doanh thực.

| Giai đoạn | Kết quả kiểm chứng | Giới hạn |
|---|---|---|
| 1. Dữ liệu | Prisma validate và migrate status, 13 migration, đối chiếu 473 đơn và Payment | Đơn cũ có số dư tổng hợp, có thể thiếu thời điểm thu |
| 2. [Hành vi](docs/01-hanh-vi.md) | 22 loại sự kiện, quyền riêng tư, tab phân tích, phễu, cohort và heatmap | Hàng đợi trình duyệt trong RAM |
| 3. [Thanh toán](docs/05-thanh-toan.md) | COD, adapter Sandbox, chữ ký và đối soát trên giao dịch mô phỏng | Chưa thử với tài khoản cổng |
| 4. Mô phỏng | Đúng 1.000 sách, 2.000 khách, 100.000 sự kiện, 10.000 đơn, 365 ngày | PostgreSQL QA dùng tmpfs |
| 5–6. [Gợi ý](docs/02-goi-y.md) | Nội dung, cộng tác, phổ biến, kết hợp, cache, gợi ý theo phiên, chuyển dự phòng | Cộng tác theo sách, chưa có ALS |
| 7. [RFM và K-Means](docs/03-phan-nhom.md) | 1.951 hồ sơ đủ điều kiện, K = 2, Silhouette 0,3620, xem trước ưu đãi | Tính lại theo yêu cầu, không gửi thông báo |
| 8. [Đánh giá và A/B](docs/04-danh-gia.md) | Kiểm thử 1.333 người mô phỏng, 191 người chưa có lịch sử, chọn trọng số trên 726 người xác thực. Đã thử kích hoạt và khôi phục, theo dõi đến hoàn trả | Chưa có thử nghiệm trực tuyến đủ mẫu |
| 9–10. Giao diện và kiểm thử | Playwright, build, lint, kiểm thử Node và Python, đo HTTP | Chưa thử tải đồng thời ở quy mô triển khai thật |

## Trang và API

Năm màn hình chính là [phân tích](http://127.0.0.1:5173/admin/analytics), [gợi ý](http://127.0.0.1:5173/admin/recommendations), [phân nhóm](http://127.0.0.1:5173/admin/customer-segments), [đánh giá và thử nghiệm](http://127.0.0.1:5173/admin/ai-evaluation) và [thanh toán](http://127.0.0.1:5173/admin/payments). Mười lăm trang còn lại dưới /admin gồm dashboard, books, categories, authors, publishers, inventory, orders, customers, coupons, reviews, banners, posts, reports, users và settings. Xem [báo cáo Admin phiên trước](reports/admin-20261216.md).

Các đường dẫn sau có tiền tố `/api`. Bản quản trị dùng middleware kiểm tra phiên và vai trò. Khách hàng và nhân viên xử lý kho, đơn không được vào các API phân tích, mô hình và giao dịch mới. Thao tác ghi từ trình duyệt dùng header `X-An-Nam-Request`. IPN có bước xác minh riêng.

| Khu vực | API |
|---|---|
| Hành vi | POST /events, /events/batch · PUT /privacy · GET /admin/behavior |
| Gợi ý | GET /recommendations/personalized, /similar/:bookId, /author/:bookId, /trending, /frequently-bought-together, /recently-viewed, /discover, /cart, /purchases dưới cùng tiền tố recommendations · GET /admin/recommendations |
| Phân nhóm | GET và POST /admin/customer-segments |
| Mô hình | GET và POST /admin/ai-evaluation · POST /admin/ai-evaluation/:id/activate |
| A/B | GET và POST /admin/experiments · POST /admin/experiments/:id/stop |
| Thanh toán | GET /payment-methods, /payments/return/:method, /payments/ipn/VNPAY · POST /payments/ipn/MOMO, /payments/:id/start, /payments/:id/query |
| Đối soát | GET /admin/payments, /admin/payments/:id · POST /admin/payments/:id/query, /admin/payments/:id/refund |

FastAPI nội bộ có POST /internal/build, /internal/suggest, /internal/benchmark và /internal/segments. API gợi ý cũ vẫn phục vụ tương thích. Kết quả đánh giá bốn thuật toán nằm tại trang Đánh giá AI.

## Mã và migration

- Cấu hình gồm `.env.example`, `compose.yaml`, `qa/compose.research.yaml`. ANALYTICS_RETENTION_DAYS mặc định 400, TRAIN_INTERVAL_HOURS mặc định 0, RFM_RULES tùy chọn. Sáu biến Sandbox ghi trong [hướng dẫn thanh toán](docs/05-thanh-toan.md).
- `api/prisma/schema.prisma` và hai thư mục migration `202612170001_intelligence`, `202612170002_cart_requests`. Bổ sung User.analytics, trường và chỉ mục Event, mở rộng trạng thái thanh toán. Thêm Payment, PaymentAttempt, PaymentTransaction, PaymentCallbackLog, PaymentStatusHistory, Refund, Experiment, Suggestion, ResearchRun, SegmentMember, CartRequest và trigger order_ledger.
- Backend trong `api/src` gồm app.js, server.js, events.js, behavior.js, commerce.js, content.js, statistics.js, gateways.js, payments.js, research.js, suggestions.js, segments.js, experiments.js. Tận dụng operations.js, management.js và các module cũ.
- AI trong `ai` gồm main.py, intelligence.py, segments.py và test_intelligence.py.
- Website trong `web/src` gồm App.jsx, tracking.js, ui.jsx, Store.jsx, Shelves.jsx, HeaderSearch.jsx, Cart.jsx, Account.jsx, Checkout.jsx, Orders.jsx, Payment.jsx và style.css. Admin dùng Layout.jsx, Behavior.jsx, Lab.jsx, Payments.jsx, Insights.jsx, Order.jsx, Common.jsx và lab.css trong `web/src/admin`.
- Kiểm thử và thực nghiệm trong `scripts` gồm research-seed.mjs, sim-admin.mjs, experiment.mjs, segment-check.mjs, payment-check.mjs, research-check.mjs. Trong `qa` gồm admin.mjs, journey.mjs, research.mjs, impressions.mjs và latency.mjs.

Kiểm đếm ngay trước và sau migration local đều có 200 sách, 102 tài khoản, 473 đơn, 5.035 sự kiện. Khi kiểm tra lại sau truy cập, số sự kiện là 5.040. Đối chiếu 473/473 đơn khớp số tiền và trạng thái, không thấy sai lệch. Các lần migration trong QA dùng database riêng.

## Khởi chạy local

PowerShell tại thư mục dự án, cần Docker Desktop. Với bản cài mới, tạo cấu hình theo README bằng `node scripts/setup-env.mjs`. Giữ nguyên .env đang dùng. API chạy prisma migrate deploy lúc khởi động.

```powershell
Set-Location C:\DATN_2\An_Nam_Book
docker compose --profile app up -d --build --wait
docker compose --profile app ps
```

Chế độ phát triển dùng `npm.cmd run dev` ở thư mục gốc hoặc `npm.cmd run dev:api` và `npm.cmd run dev:web` ở hai cửa sổ. Khi cần tạo lại client cho công cụ chạy trực tiếp trên máy, dùng `npm.cmd --prefix api/prisma run generate`. Trên cửa hàng local, dùng tài khoản quản trị đã cấp. Tài khoản super_admin hiện có có thể tạo một nhân viên thử quyền admin tại /admin/users, dùng email thử riêng và mật khẩu ngẫu nhiên. Không đổi mật khẩu của tài khoản sẵn có để thử.

## Tái tạo thí nghiệm

Các lệnh sau dùng Compose QA, không dùng database cửa hàng. Để mở lại phiên hiện tại, đặt SIM_ID thành 171201 và chỉ chạy lệnh port hoặc tạo thêm tài khoản thử riêng. Khi tái tạo, dùng một mã số mới và chạy toàn bộ khối. Số lượng điều chỉnh bằng SIM_BOOKS, SIM_USERS, SIM_EVENTS, SIM_ORDERS và SIM_SEED. Mặc định seed 1701 và kết thúc trước ngày 17/12/2026 theo giờ Việt Nam. Script dừng nếu database sai mẫu hoặc đã có dữ liệu. Tài khoản mô phỏng dùng email .invalid và mật khẩu ngẫu nhiên. Dữ liệu tạm sẽ mất khi Docker khởi tạo lại container PostgreSQL QA. [Bảng đo đã lưu](docs/ket-qua-mo-phong.csv) được giữ trong dự án.

```powershell
$env:SIM_ID = Get-Date -Format yyyyMMddHHmmss
$qa = @('compose','-p','ansadminqa','-f','qa/compose.auth.yaml','-f','qa/compose.journey.yaml','-f','qa/compose.research.yaml')
docker @qa up -d --build --wait lab-api lab-web
docker @qa exec -T lab-api node scripts/research-seed.mjs
docker @qa exec -T lab-api node scripts/segment-check.mjs
docker @qa exec -T lab-api node scripts/experiment.mjs
docker @qa port lab-web 5173
```

Tạo tài khoản mới chỉ trong lab bằng hộp thoại nhập của PowerShell. Email phải có đuôi .test hoặc .invalid. Mật khẩu ít nhất 16 ký tự và không dùng lại giữa các môi trường. Script từ chối ghi đè. Không đưa mật khẩu lên dòng lệnh hoặc lưu trong Git.

```powershell
$cred = Get-Credential -Message 'Nhập email và mật khẩu quản trị thử nghiệm'
$env:SIM_ADMIN_EMAIL = $cred.UserName
$env:SIM_ADMIN_PASSWORD = $cred.GetNetworkCredential().Password
try {
  docker @qa exec -T -e SIM_ADMIN_EMAIL -e SIM_ADMIN_PASSWORD lab-api node scripts/sim-admin.mjs
  $env:LAB_URL = 'http://' + (docker @qa port lab-web 5173)
  node qa/latency.mjs
} finally {
  $env:SIM_ADMIN_EMAIL = $null
  $env:SIM_ADMIN_PASSWORD = $null
  $cred = $null
}
```

Mở địa chỉ LAB_URL kèm /admin/ai-evaluation. Khi đổi SIM_ID, chạy lại lệnh up để chọn database tương ứng. Không dùng down hoặc tạo lại db nếu muốn tiếp tục thí nghiệm hiện tại.

## Bằng chứng kiểm thử

- `npm.cmd test` qua 10/10. `python -m unittest test_ranker test_intelligence` trong container AI qua 7/7. Oxlint không còn cảnh báo trong các tệp kiểm tra. Vite build thành công. Có cảnh báo chỉ thị use client của thư viện và gói ExcelJS tải theo nhu cầu khoảng 939 kB trước gzip.
- `scripts/db-check.sh` qua kiểm tra quyền, địa chỉ, giỏ, tranh tồn, đồng thời, đơn lặp, rollback, coupon, hoàn kho và doanh thu. `scripts/payment-check.mjs` qua IPN giả lập, hoàn một phần và hoàn hết. `scripts/research-check.mjs` qua quyền riêng tư, sự kiện giả, kích hoạt và khôi phục, A/B từ nhấp đến mua rồi trả hàng, mất kết nối FastAPI và ngắt Redis trong tiến trình thử.
- Chrome qua Playwright đã kiểm tra 20 trang quản trị ở 1.440, 768 và 390 px. Luồng khách thử ở 390, 768 và 1.920 px kiểm tra header, đăng ký OTP Mailpit, hồ sơ, tìm, yêu thích, COD và xác nhận đơn. Đã thử thẻ ngoài màn hình, cuộn lại, nhấp và mở trang sách. Trên lab đã thử chọn nhóm, xem trước chiến dịch, chọn tập lạnh, tải CSV và Excel. Bản local chính đã thử đăng nhập và tải trực tiếp năm màn hình trọng tâm.
- `qa/latency.mjs` gửi HTTP qua Vite trên localhost vào Compose lab, một yêu cầu làm nóng rồi 50 yêu cầu tuần tự mỗi trường hợp. Tính từ lúc gọi fetch đến khi đọc xong JSON, dùng phần tử thứ 25 và 48 theo thứ tự tăng dần. Không đo tải đồng thời.

| Trường hợp | p50 (ms) | p95 (ms) |
|---|---:|---:|
| GET admin/behavior, giữ cookie, 01/09–16/12/2026 | 12,75 | 26,48 |
| GET recommendations/personalized, một khách vãng lai, 50/50 trúng cache | 23,97 | 33,15 |
| Cùng API, cookie mới mỗi lần, 0/50 trúng cache danh sách | 35,62 | 50,12 |

## Giới hạn cần xử lý tiếp

1. Cấp khóa và tên miền HTTPS Sandbox để kiểm tra VNPay và MoMo thực tế. Xây quy trình đối soát khoản thu muộn và hoàn chưa rõ kết quả. Không gửi giao dịch thật.
2. Chốt cỡ mẫu và thời gian A/B trước thử nghiệm với độc giả. Điểm đo mô phỏng không đại diện cho người mua thực.
3. Lưu phiên bản dữ liệu danh mục theo thời gian, đánh giá chính xác từng bản phát hành, bổ sung chính sách xóa hồ sơ khỏi ảnh chụp huấn luyện cũ và kiểm thử tải nhiều tiến trình.
4. Nếu cần chịu được đóng tab khi mất mạng dài, bổ sung hàng đợi bền vững có kiểm soát quyền riêng tư. Hiện phân nhóm tính theo yêu cầu và chiến dịch chỉ có chế độ xem trước.
