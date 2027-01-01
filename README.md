# An Nam Book

Ứng dụng tiếng Việt bán sách COD. React gọi Express qua `/api`. Express quản lý tài khoản, giỏ, tồn kho, đơn và sự kiện trong PostgreSQL qua Prisma. FastAPI xếp hạng sách. Redis giữ kết quả gợi ý trong 10 phút.

## Kho sách FAHASA và ảnh trong PostgreSQL

Cửa hàng local có **1.000 sách FAHASA đang bán** và 200 sách DEMO đã ẩn. Xem [danh mục](http://127.0.0.1:5173/danh-muc-sach), [Admin](http://127.0.0.1:5173/admin/books?source=FAHASA&status=visible) và [báo cáo nhập ngày 01/01/2027](reports/BOOKS_IMPORT_REPORT.md). Để mở lại database đã nhập, chạy từ thư mục gốc trong PowerShell với Docker Desktop và Node 22.12 trở lên.

```powershell
docker compose --profile app up -d --build --wait
npm.cmd run books:verify
```

Lệnh `npm.cmd run dev` vẫn khởi động Compose với chế độ watch. Backend dùng Prisma migrate deploy lúc khởi động. Với volume cũ chưa nâng cấp, hãy sao lưu PostgreSQL trước khi khởi động API có migration mới. Cửa hàng dùng được ảnh sau khi rebuild nhờ bảng ProductImage trong volume pgdata. Chỉ các lệnh kiểm tra và nhập cần thư mục nguồn.

### Nhập hoặc đối chiếu nguồn mới

Cài phụ thuộc bằng `npm.cmd ci` nếu máy chưa có. Đặt bộ sách trong `Data/Fahasa` hoặc chỉ định `BOOKS_DIR`. JSON là nguồn duy nhất để ghi. CSV đối chiếu đủ 12 trường theo sourceId, ô giá bìa trống tương ứng null. Trình nhập đọc nguồn ở chế độ chỉ đọc, giải mã tệp trong `covers/` và so SHA-256. Giữ file nguồn và dump ngoài Git và Docker build.

```powershell
npm.cmd run books:check
npm.cmd run books:import
npm.cmd run books:verify
```

- `books:validate` chỉ kiểm tra nguồn. `books:check`, `books:preview` và `books:import -- --dry-run` đối chiếu thêm PostgreSQL và AI, không ghi DB.
- `books:import` kiểm tra Docker local và tên DB, ghi `backups/bookstore-<UTC>.dump` rồi đọc toàn bộ bằng pg_restore. Một giao dịch Prisma Serializable có khóa tư vấn xử lý từng nhóm 50 cuốn. Nếu một nhóm lỗi, toàn bộ giao dịch bị hủy. Lệnh kiểm tra lại DB, dựng chỉ mục AI và tăng phiên bản cache sách và thống kê đúng DB. Nhật ký mỗi lần ghi nằm trong `backups/books/`. Nếu bước Redis hoặc AI lỗi sau khi giao dịch đã hoàn tất, khôi phục dịch vụ rồi chạy lại lệnh nhập.
- Khóa ghép `source + sourceId` giữ ID và slug. Trình nhập nâng cấp bản nháp cũ, nhận giá mới khi giá trước đó còn khớp nguồn và bỏ qua bản ghi đã đồng bộ. Khác biệt nội dung, ảnh, giá quản trị, trạng thái ẩn hoặc tên trùng với sách cũ cần đối chiếu qua `*-errors.json`. Không ghép theo tên.
- **Kho thử nghiệm** dùng `demoOpeningStock` trong `scripts/books-local.json`, hiện là 10 cuốn mỗi đầu sách mới hoặc bản nháp chưa có tồn. Giữ nguyên mọi tồn đã nhập, kể cả 0. Khi nhập lần đầu, sách được gán nhóm theo nhan đề, tác giả, mô tả và TF-IDF rồi công khai. Các nhãn đã rà soát theo phần số của mã `fahasa_…` nằm trong `scripts/books-reviewed.json`. Khi chạy lại, chỉ gán lại nhóm đã duyệt nếu sách còn ở nhóm do lần nhập trước gán. Chỉ ẩn nguồn DEMO sau khi đủ 1.000 sách thật. Đối chiếu tồn thực và [duyệt sách còn thiếu căn cứ phân loại](http://127.0.0.1:5173/admin/books?source=FAHASA&missing=review) trước khi sử dụng cho kinh doanh.
- `books:verify` so nguồn với DB, kiểm tra AI, duyệt 20 trang API mỗi trang 50 cuốn, tải và đối chiếu toàn bộ ảnh qua cổng `DEV_WEB_PORT` (mặc định 5173). Tùy chọn cũ `--with-source` vẫn được chấp nhận. Biến `BOOKS_TEST_DB=book_qa_<số>` chỉ dành cho QA tách biệt và bỏ qua HTTP của cửa hàng chính. Để trống biến khi làm việc với `bookstore`.
- Khi cần hoàn tác, chạy riêng `npm.cmd run books:rollback`. Lệnh sao lưu trước, đọc lần nhập gần nhất có thay đổi trong ResearchRun, kiểm tra phiên bản từng sách rồi khôi phục giá, kho, danh mục, trạng thái và ProductOrigin. Nếu có chỉnh sửa sau nhập, giao dịch dừng. Sách mới được giữ ở dạng nháp, các liên kết, danh mục, nhật ký kiểm toán và biến động kho được bảo lưu. Lần nhập lại không có thay đổi giữ nguyên mốc hoàn tác. Đợt điều chỉnh danh mục được ghi riêng nên hoàn tác một lần chỉ phục hồi các nhóm của đợt đó.

### Sử dụng kho sách

Giá bán và giá bìa là số nguyên đồng trong Product.price và Product.listPrice. API dùng name, coverUrl, sourceId và discountPercent. Trường nguồn chi tiết và dữ liệu ảnh nhị phân nằm riêng. `GET /api/books/:id/cover` kiểm tra quyền và hỗ trợ ETag. `GET /api/products?paged=1&page=1&size=20` nhận q, category, author, publisher, min, max, discount=1 và sort=asc|desc|new|discount. Thêm semantic=1 để mở rộng tìm kiếm bằng nội dung. Sách mới dựa trên thời điểm thêm vào kho nếu thiếu ngày phát hành. Khi quản trị chưa chọn sách nổi bật, trang chủ hiển thị các cuốn tiết kiệm nhiều tiền nhất theo giá bìa. Bán chạy chỉ tính đơn đã hoàn thành và đã thanh toán.

Trong Admin, chọn **Nguồn sách → FAHASA**. Dùng **Xem** để đối chiếu bìa, gợi ý, ghi công và mô tả. Dùng **Sửa** để đổi danh mục, ảnh, giá và trạng thái. **Sửa giá và kho** hoặc **Nhập giá và kho** hỗ trợ tối đa 1.000 dòng CSV UTF-8 hay Excel với tiêu đề `Mã sách,Giá bán,Tồn kho,Giá nhập,Giá niêm yết`. Số tồn là giá trị tuyệt đối, ô trống giữ dữ liệu cũ. Giá và tên trong OrderItem được lưu tại thời điểm đặt đơn.

## Tài khoản, giỏ hàng và thanh toán COD

Bảng Tài khoản dẫn tới đăng nhập, đăng ký hoặc hồ sơ tại `/tai-khoan`. Giỏ hàng ở `/gio-hang`, thanh toán ở `/thanh-toan`. Phí vận chuyển và ngưỡng miễn phí lấy từ cấu hình cửa hàng. Tổng COD bằng tiền sách cộng phí giao hàng và trừ ưu đãi hợp lệ.

Với database hiện có, chạy `docker compose up -d --build api web`. API tự chạy `prisma migrate deploy` trước khi phục vụ. Khi chạy Node trực tiếp, cấu hình `DATABASE_URL` trỏ đúng PostgreSQL rồi chạy các lệnh sau từ thư mục gốc trước khi mở hai tiến trình dev như thường lệ.

```sh
npm --prefix api/prisma run generate
npm --prefix api/prisma run migrate
```

Migration `202612070003_profile_search` bổ sung ngày sinh (DATE), giới tính, tìm kiếm với PostgreSQL unaccent và loại sự kiện `search_click`. Thông tin hồ sơ mới là tùy chọn với tài khoản cũ.

Migration sổ địa chỉ chép nguyên văn những địa chỉ nhận hàng khác nhau từ đơn cũ vào sổ của từng khách, chọn địa chỉ dùng gần nhất làm mặc định ban đầu. Khách chọn lại đơn vị hành chính khi sửa hoặc đặt đơn mới với địa chỉ đó. Mỗi đơn giữ tên, điện thoại, địa chỉ, ghi chú, tên sách, giá và số lượng lúc đặt. Email chỉ đọc. Tài khoản có bằng chứng xác minh OTP hiển thị nhãn “Email đã xác minh”.

### Nguồn và cập nhật danh mục địa chỉ

Danh mục gốc theo Quyết định 19/2025/QĐ-TTg có 34 đơn vị cấp tỉnh và 3.321 đơn vị cấp xã. Đối chiếu danh sách văn bản của Cục Thống kê ngày 07/12/2026, gồm Nghị quyết 237/NQ-UBTVQH16 và 30/2026/QH16 về Đồng Nai, 36/2026/QH16 về Quảng Ninh, 388/NQ-UBTVQH16 và 39/2026/QH16 về Bắc Ninh. Mốc hiệu lực mới nhất hiển thị là 20/09/2026. [Quyết định 19/2025/QĐ-TTg](https://datafiles.chinhphu.vn/cpp/files/vbpq/2025/7/19ttg.signed.pdf) · [Danh sách văn bản của Cục Thống kê](https://danhmuchanhchinh.nso.gov.vn/NghiDinh.aspx)

Bản phân phối JSON của Địa Chỉ Việt ngày **05/11/2026**, theo văn bản đến **20/09/2026**, được rút gọn thành mã, tên và quan hệ tỉnh–xã trong `api/data/administrative-units.json`. Có đủ **34 tỉnh/thành và 3.321 xã/phường/đặc khu**. Mã tỉnh dài hai ký tự, mã xã dài năm ký tự. Máy chủ đọc bản kèm theo lúc khởi động. Khách tự nhập địa chỉ chi tiết và xác nhận địa chỉ kiểu cũ, kể cả trường hợp một địa bàn cũ tách thành nhiều xã. [Dữ liệu mở Địa Chỉ Việt](https://diachiviet.com/du-lieu-mo/) · [Giấy phép CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)

Để cập nhật, kiểm tra nghị quyết và số lượng mới trên hai nguồn trên. Chạy một trong hai lệnh sau. Với bản có số lượng chính thức mới, cập nhật số lượng kỳ vọng trong script theo phiên bản nguồn trước khi nhập.

```sh
npm run import:addresses
npm run import:addresses -- path/to/tinh.json path/to/xa.json
```

Lệnh kiểm tra phiên bản hai bảng, mã trùng, định dạng mã, tỉnh cha, tổng số và số xã từng tỉnh. Chỉ khi kiểm tra đạt mới thay thế toàn bộ bản cục bộ. Sau đó khởi động lại API dev hoặc dựng lại image API. Lần cài đặt thông thường đã có sẵn danh mục trong repo.

## Các bước chạy dự án trên Windows

### 1. Mở Docker Desktop và kiểm tra môi trường

Cài Node.js từ **22.12** và Docker Desktop dùng **Linux containers**, có Docker Compose hỗ trợ `up --watch` và `sync+restart`. Lần dựng đầu cần Internet để tải image và thư viện. Mở Docker Desktop từ menu Start, chờ **Engine running**, rồi mở PowerShell và chạy từng khối lệnh theo thứ tự.

```powershell
cd C:\DATN_2\An_Nam_Book
node --version
docker compose version
docker info --format '{{.ServerVersion}}'
```

Lệnh cuối phải in ra số phiên bản máy chủ Docker. Nếu thấy lỗi chứa `dockerDesktopLinuxEngine`, kiểm tra trạng thái trong cửa sổ Docker Desktop rồi chạy lại lệnh cuối trước khi sang bước 2.

### 2. Tạo cấu hình cho lần chạy đầu

```powershell
cd C:\DATN_2\An_Nam_Book
node scripts/setup-env.mjs
docker compose config --quiet
```

Script tạo `C:\DATN_2\An_Nam_Book\.env` và sinh mật khẩu ngẫu nhiên. Nếu đã có tệp này, script giữ các giá trị hiện tại. Nếu Compose báo thiếu biến, đối chiếu với `.env.example`. Chọn `POSTGRES_PASSWORD` gồm chữ và số cho cơ sở dữ liệu mới, còn `DEMO_PASSWORD` cần dài ít nhất 10 ký tự. Dùng lại mật khẩu PostgreSQL đã thiết lập cho volume hiện có. Lệnh kiểm tra cấu hình thành công sẽ trở về dấu nhắc PowerShell.

### Cấu hình email xác thực

Chạy `node scripts/setup-env.mjs` từ thư mục gốc để sinh hai khóa độc lập `JWT_SECRET` và `OTP_SECRET` trong `.env`. Đối với bản cài cũ, script bổ sung khóa còn thiếu. Khi nâng cấp từ cookie phiên cũ, người dùng cần đăng nhập lại.

Chép các biến SMTP từ `.env.example` vào `.env`. Đặt `SMTP_HOST` theo nhà cung cấp hộp thư, dùng `SMTP_PORT=587` cho STARTTLS hoặc `465` cho TLS trực tiếp. Điền tài khoản SMTP vào `SMTP_USER`, mật khẩu SMTP hoặc mật khẩu ứng dụng vào `SMTP_PASS`. Đặt `MAIL_FROM` thành địa chỉ của chủ website đã được nhà cung cấp xác nhận cho phép gửi. Với website HTTPS, đặt `COOKIE_SECURE=true`. Vite chuyển tiếp /api đến Express qua mạng nội bộ Docker.

Sau khi chỉnh cấu hình, chạy từ thư mục gốc:

```powershell
docker compose up -d --build --wait api web
```

API chạy `npm --prefix api/prisma run migrate` khi khởi động. Migration `202612040002_email_auth` bổ sung bảng mã xác minh và bảng giới hạn yêu cầu. Nếu chạy ngoài Docker, cấu hình `DATABASE_URL` trong môi trường shell rồi chạy `npm --prefix api/prisma install`, `npm --prefix api/prisma run generate` và `npm --prefix api/prisma run migrate`.

Đăng ký tại `/dang-ky`, khôi phục mật khẩu tại `/quen-mat-khau`. OTP có hạn 5 phút, gửi lại sau 60 giây, tối đa 5 lần nhập mỗi mã. Mỗi giờ, API nhận tối đa 8 yêu cầu gửi theo email, 60 theo IP, 40 yêu cầu xác minh theo email và 150 theo IP. Sau xác minh, khách có 5 phút để đặt mật khẩu. Các yêu cầu ghi qua API cần header `X-An-Nam-Request: 1`; frontend gửi tự động, API chỉ phục vụ trình duyệt cùng nguồn.

Để chạy bộ kiểm thử với PostgreSQL tạm và hộp thư Mailpit bắt buộc STARTTLS:

```powershell
docker compose -p annamauth-test -f qa/compose.auth.yaml run --build --rm api
docker compose -p annamauth-test -f qa/compose.auth.yaml down
```

### 3. Khởi động dịch vụ và nạp dữ liệu demo

```powershell
cd C:\DATN_2\An_Nam_Book
docker compose up -d
```

Lệnh này khởi động PostgreSQL, Redis và FastAPI. Mở hai terminal tại thư mục dự án. Trong terminal thứ nhất chạy `cd api` rồi `npm run dev` để dựng backend, áp dụng migration và xem log Express. Trong terminal thứ hai chạy `cd web` rồi `npm run dev` để mở Vite. Cả hai ứng dụng theo dõi mã nguồn trên máy. Từ thư mục gốc, `docker compose --profile app ps` hiển thị cả năm dịch vụ.

Chỉ với cơ sở dữ liệu demo mới, có thể nạp dữ liệu mẫu từ thư mục gốc.

```powershell
cd C:\DATN_2\An_Nam_Book
docker compose exec -T api node api/prisma/seed.js --full
```

Trên cơ sở dữ liệu mới, dòng tổng kết của seed phải hiển thị **200 sách** và **5.000 sự kiện**.

### 4. Mở website và đăng nhập

Mở [trang nhà sách](http://127.0.0.1:5173/) và chọn **Đăng nhập**. Nếu đã đổi `DEV_WEB_PORT` trong `.env`, thay `5173` bằng cổng đó. Mật khẩu chung của các tài khoản demo là giá trị `DEMO_PASSWORD` dùng lúc seed lần đầu.

| Tài khoản | Vai trò và dữ liệu ban đầu |
| --- | --- |
| `ban2@demo.test` | Khách mới, chưa có lịch sử. |
| `ban0@demo.test` | An, thường đọc văn học. |
| `ban1@demo.test` | Minh, thường đọc công nghệ. |
| `admin@demo.test` | Quản trị sách, tồn kho, đơn và báo cáo. |

Chỉ trong database seed riêng, để thử một đơn COD, đăng nhập bằng `ban2@demo.test`, tìm **Mùa gió qua phố**, mở sách mã `S001` rồi thêm 2 cuốn vào giỏ. Với giá ban đầu, tổng là **160.000 đồng**. Nhập thông tin người nhận, chọn **Xác nhận đặt hàng** rồi mở **Đơn hàng** để xem lại.

Image API tạo Prisma Client khi build và chạy `prisma migrate deploy` trước khi lắng nghe. FastAPI nạp trọng số từ `ai/model.json` và xây ma trận TF-IDF ở yêu cầu đầu tiên. Khi danh mục đổi nội dung, dịch vụ tính lại ma trận. Giao diện dùng Vite chuyển tiếp đến Express. Docker chỉ công bố cổng web trên loopback.

**Kiểm tra nhanh sau khi mở.** Endpoint `health` kiểm tra Express. Endpoint `ready` đọc bảng sách trong PostgreSQL.

```powershell
cd C:\DATN_2\An_Nam_Book
curl.exe -i http://127.0.0.1:5173/api/health
curl.exe -i http://127.0.0.1:5173/api/ready
curl.exe http://127.0.0.1:5173/api/products/fahasa_262
docker compose logs --tail=30 api ai
```

**Hai chế độ seed.** Trên DB trống, `docker compose exec -T api node api/prisma/seed.js` tại thư mục gốc tạo 10 sách, 5 thể loại và tài khoản demo. Thêm `--full` để có tổng cộng 200 sách, 100 hồ sơ khách, một quản trị viên và 5.000 sự kiện. Seed dùng mã cố định và bỏ qua mã đã tồn tại, giữ giá, tên, mật khẩu và tồn kho đã sửa. Các đơn mô phỏng là lịch sử trước lúc cửa hàng mở với tồn đầu kỳ. Dùng project thử mới nếu muốn đổi `DEMO_END` và tái tạo toàn bộ lịch sử.

### 5. Dừng dự án và mở lại vào buổi sau

Khi dùng xong, dừng các dịch vụ. PostgreSQL lưu dữ liệu trong volume `pgdata` của project Compose.

```powershell
cd C:\DATN_2\An_Nam_Book
docker compose --profile app stop
```

Buổi sau, mở Docker Desktop, chạy lệnh dưới đây rồi truy cập lại trang nhà sách. Chỉ cần seed ở lần thiết lập dữ liệu demo.

```powershell
cd C:\DATN_2\An_Nam_Book
docker compose up -d --wait api web
```

## Các quyết định cần bảo vệ

- **Giá và đơn COD.** Backend khóa dòng người dùng trước khi sửa giỏ hoặc đặt đơn. Cặp duy nhất `userId + requestId` nhận diện lần đặt. Trong cùng giao dịch, backend khóa tồn theo thứ tự mã sách bằng phép giảm có điều kiện, đọc đơn giá, tạo đơn và dòng đơn, ghi một purchase rồi dọn giỏ. Nếu bất kỳ dòng nào không đủ hàng, toàn bộ giao dịch quay lui. Hủy khóa dòng đơn và hoàn kho một lần khi đơn còn chờ xác nhận.
- **Phiên và sự kiện.** JWT HS256 có hạn 15 phút, nằm trong cookie HttpOnly. API kiểm tra chữ ký, issuer, audience, thời hạn và bản ghi phiên trong PostgreSQL. Người dùng đăng nhập lại khi hết hạn. Phiên hành vi dùng cookie riêng và bắt đầu phiên mới sau 30 phút không hoạt động. Server gán thời gian UTC. Khóa chính của sự kiện là eventId. Click tham chiếu impression đã ghi và server lấy lại vị trí, phiên bản từ chính impression đó. Purchase là sự kiện lịch sử ở thời điểm đặt COD, kể cả khi đơn được hủy sau đó.
- **Gợi ý.** Baseline đếm các sessionId mua khác nhau cho mỗi sách trong cửa sổ 30 ngày ngay trước lúc dự đoán. TF-IDF dùng thể loại, tác giả và mô tả. Hồ sơ cộng các vector theo trọng số xem/thêm/mua 1/3/5. Node loại sách đã đặt mua, ẩn, hết hàng và mã trùng, lấy tối đa 5, bù từ baseline nếu thiếu. Cache tách theo DB, tài khoản, phiên bản mô hình và số phiên bản lịch sử. Tương tác mới tăng phiên bản trong giao dịch. Khi trúng cache vẫn đọc lại điều kiện bán. Hết thời hạn gọi Python dùng baseline. Khi Redis lỗi vẫn truy vấn nguồn gốc.
- **Dashboard.** Hai ngày nhập là ngày địa phương ở Việt Nam, tính đến hết ngày cuối. Phễu chỉ ghi nhận các bước xảy ra theo thứ tự thời gian trong khoảng lọc, mỗi phiên tối đa một lần mỗi bước. CTR lấy nhóm impression trong khoảng lọc rồi đếm bao nhiêu impression từng có click. Danh sách quan tâm đếm view_product. Có danh sách sự kiện gần nhất để đối chiếu mã phiên, đơn và thẻ.
- **Phạm vi triển khai.** Tiền là số nguyên VND. Các trạng thái đơn gồm chờ xác nhận, đã xác nhận, hoàn thành hoặc đã hủy. Tài khoản tự đăng ký luôn là khách. Bìa FAHASA do API phục vụ từ PostgreSQL.

## Kiểm thử và đánh giá

**Kiểm tra độc lập bằng Node** tại thư mục gốc. Hai lệnh đọc dữ liệu sinh theo seed, chạy được khi Docker đang tắt.

```powershell
cd C:\DATN_2\An_Nam_Book
npm.cmd test
npm.cmd run evaluate
```

Kết quả hiện có trong [CSV tham chiếu](reports/evaluation-reference.csv). Hai phương pháp dùng cùng ứng viên và người dùng. Dữ liệu chia theo thời gian thành 3.500 / 750 / 750 sự kiện. Trên mỗi tập, lấy thời điểm bắt đầu làm cutoff và đơn đầu kỳ dự đoán làm mục tiêu cho từng người. Chỉ xét sách còn là ứng viên chưa mua ở cutoff. Mô tả và tồn đầu kỳ mô phỏng có sẵn từ đầu. Chọn cấu hình trên tập hiệu chỉnh theo NDCG rồi Hit Rate, giữ cấu hình đầu khi hòa. Lần chạy hiện tại có 53 người đủ điều kiện hiệu chỉnh và 54 người ở tập cuối. Khi chạy với FastAPI, script kiểm tra thứ tự mã sách khớp bản tham chiếu trước khi xuất CSV scikit-learn.

```powershell
cd C:\DATN_2\An_Nam_Book
docker compose exec -T api node scripts/evaluation.mjs --service
docker compose cp api:/app/reports/evaluation-sklearn.csv ./reports/evaluation-sklearn.csv
```

**Nghiệm thu sạch bằng PowerShell.** Chạy tại thư mục gốc sau khi Docker hoạt động. Script sao chép mã nguồn sang thư mục tạm, tạo mật khẩu mới, tên project, volume, DB thử và cổng ngẫu nhiên. Các phép đặt, hủy, đổi tên và hoàn kho đều thực hiện trên dữ liệu thử. Kết quả CSV, benchmark được chép về `reports/`. Script in đường dẫn và lệnh dừng project thử khi kết thúc.

```powershell
cd C:\DATN_2\An_Nam_Book
.\scripts\verify.ps1 -Benchmark
```

Bỏ `-Benchmark` để chạy phần chức năng. Bộ nghiệm thu bao gồm seed lặp, API phân quyền, hai khách tranh cuốn cuối, gửi lại đặt/hủy, rollback giỏ nhiều dòng, eventId và liên kết click, kiểm tra cache cũ, mất AI/Redis, Chromium thao tác qua Vite, đổi tên bằng SQL rồi tải lại UI, restart và `pg_dump`/`pg_restore` sang một database mới. Phép đo tải dùng 10 tài khoản đồng thời trong **5 phút cho mỗi chế độ**. Với cache lạnh, xóa đúng khóa của tài khoản trước từng request, ngoài khoảng đo. File `reports/benchmark.json` chỉ xuất sau khi đo, có p95, tỷ lệ lỗi và cấu hình CPU, RAM, giới hạn container. Mục tiêu p95 nóng là dưới 500 ms.

### Nghiệm thu OTP và đặt COD trên trình duyệt

Từ thư mục gốc, chạy `docker compose -p annamjourney -f qa/compose.auth.yaml -f qa/compose.journey.yaml up -d --build` cho bộ thử có PostgreSQL tạm, Mailpit STARTTLS, Redis, FastAPI, Express và Vite. Xem cổng loopback được cấp bằng `docker compose -p annamjourney -f qa/compose.auth.yaml -f qa/compose.journey.yaml ps`. Đặt `JOURNEY_URL` và `MAILPIT_URL` thành URL web và Mailpit tương ứng. Trong môi trường đã cài Playwright 1.55 và Chromium, chạy `node qa/journey.mjs`. Có thể đặt `CHROMIUM_PATH` trỏ đến Chrome trên máy. Dừng bộ thử bằng cùng lệnh Compose với `down`; PostgreSQL tạm được giải phóng cùng container.

## Bản đồ mã nguồn

| Đường dẫn | Vai trò |
| --- | --- |
| `web/src/` | Tìm kiếm, chi tiết, gợi ý, xác thực, giỏ, đơn, quản trị và báo cáo. |
| `api/src/app.js`, `commerce.js` | Hợp đồng HTTP, quyền truy cập và giao dịch nghiệp vụ. |
| `api/prisma/` | Schema, migration, kết nối DB/Redis, bộ sinh dữ liệu và seed. |
| `api/src/events.js`, `metrics.js`, `recommend.js` | Phiên hành vi, đo lường, cache và điều phối AI. |
| `ai/ranker.py`, `ai/main.py` | Mô hình nội dung và endpoint nội bộ `POST /internal/rank`. |
| `scripts/`, `qa/` | Đánh giá, đo tải, kiểm thử độc lập, tích hợp và trình duyệt. |
| `compose.yaml` | Năm dịch vụ sản phẩm và profile Chromium dùng cho QA. |

Từ thư mục gốc cũng có thể chạy `npm run dev:api` và `npm run dev:web` trong hai terminal. Vite phục vụ http://127.0.0.1:5173 và chuyển tiếp /api đến api:3001.

Frontend và Express dùng lockfile ở gốc. Gói Prisma/Redis có manifest riêng với phiên bản trực tiếp cố định. Môi trường phát triển bị chặn registry nên chưa tạo được lockfile phụ thuộc bắc cầu cho gói này. Sau lần build có mạng, tại thư mục gốc có thể lấy lockfile đã giải quyết bằng `docker compose cp api:/app/api/prisma/package-lock.json api/prisma/package-lock.json`. Dockerfile dùng `npm ci` khi file này có mặt.

[Kịch bản bảo vệ 8 phút](docs/demo.md) · [Nhật ký và kết quả thực tế](docs/progress.md)
# An_Nam_Book
