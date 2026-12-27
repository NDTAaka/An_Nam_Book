# Nhà sách

Ứng dụng tiếng Việt bán sách COD. React gọi Express qua `/api`. Express quản lý tài khoản, giỏ, tồn kho, đơn và sự kiện trong PostgreSQL qua Prisma. FastAPI xếp hạng sách. Redis giữ kết quả gợi ý trong 10 phút.

## Kho sách FAHASA và ảnh trong PostgreSQL

Đợt nhập ngày 27/12/2026 đã lưu 1.000 sách và 1.000 bìa trong database Compose `bookstore`. [Mở danh sách bản nháp](http://127.0.0.1:5173/admin/books?source=FAHASA&status=draft) bằng tài khoản quản trị. Chỉ cần chạy các lệnh dưới đây để mở lại một bản cài đặt đã nhập dữ liệu.

```powershell
cd C:\DATN_2\An_Nam_Book
docker compose --profile app up -d --wait
npm run books:verify
```

Cửa hàng đọc từ API. Bảng `ProductImage` chứa `imageData Bytes` (PostgreSQL `BYTEA`), MIME, dung lượng, kích thước và SHA-256. `GET /api/books/:id/cover` kiểm tra trạng thái và quyền trước khi trả ảnh hoặc HTTP 304. API danh sách chỉ trả đường dẫn ảnh. Ảnh nháp chỉ dành cho ADMIN và SUPER_ADMIN. Các thư mục nguồn, bản sao lưu và thông tin nguồn riêng trong `ProductOrigin` không được phân phối qua web.

### Cách duyệt sách trước khi bán

1. Lọc **Nguồn sách → FAHASA**. Dùng **Kiểm tra dữ liệu** để tìm sách thiếu giá, tồn kho, thông tin phụ hoặc danh mục chờ duyệt. Mở **Xem** để kiểm tra bìa, tác giả, mô tả và sách tương tự. Đối chiếu đúng ấn bản vì ảnh từ ViOCRVQA có thể khác bản in.
2. Chọn một hoặc nhiều dòng rồi **Sửa giá và kho**. Hoặc chọn **Tải mẫu giá và kho** và nhập lại bằng **Nhập giá và kho**. Excel .xlsx hoặc CSV UTF-8 dùng tiêu đề `Mã sách,Giá bán,Tồn kho,Giá nhập,Giá niêm yết`. Chỉ mã sách và ít nhất một giá trị cần sửa là bắt buộc. Dùng số nguyên đồng, không định dạng phân tách hàng nghìn. Ô trống giữ giá trị cũ. Tồn kho là số tuyệt đối sau điều chỉnh. Mỗi tệp tối đa 1.000 dòng, có xem trước và xác nhận. Lỗi một dòng hủy cả giao dịch.
3. Mở **Sửa**, xác nhận danh mục được đề xuất hoặc chọn danh mục khác. Chỉ bật **Đang kinh doanh** sau khi đã có giá bán dương và số tồn xác định. Tồn bằng 0 tương ứng hết hàng. Giá nhập, giá niêm yết, số trang và ISBN còn thiếu có thể bổ sung sau. Nhập tệp giá không tự xuất bản.
4. **Ẩn sách mẫu** cần xác nhận và chỉ áp dụng với nguồn DEMO sau khi kiểm chứng đủ 1.000 cặp sách và bìa. Nên duyệt sách thật trước để tránh cửa hàng trống. Các đơn cũ, lịch sử và liên kết được giữ. Script seed demo sẽ dừng khi database đã chứa FAHASA.

### Tái tạo trên một bản cài đặt khác

Trước khi áp dụng migration cho một database có dữ liệu, tạo bản sao lưu riêng. Ví dụ PowerShell từ thư mục gốc với Docker Desktop và Node 22.12 trở lên.

```powershell
npm ci
docker compose up -d --wait db redis ai
New-Item -ItemType Directory -Path backups -Force | Out-Null
$file = "books_$(Get-Date -Format yyyyMMddHHmmss).dump"
docker compose exec -T db pg_dump -U bookstore -d bookstore -Fc -f "/tmp/$file"
if ($LASTEXITCODE -ne 0) { throw "Sao lưu thất bại" }
docker compose cp "db:/tmp/$file" "backups/$file"
if ($LASTEXITCODE -ne 0) { throw "Sao chép thất bại" }
docker compose exec -T db pg_restore -l "/tmp/$file" | Out-Null
if ($LASTEXITCODE -ne 0) { throw "Không đọc được bản sao lưu" }
docker compose --profile app up -d --build --wait
npm run books:validate
npm run books:preview
npm run books:import
npm run books:verify -- --with-source
```

Migration `202612270001_fahasa` được API thực thi qua Prisma migrate deploy. Nguồn mặc định `Data/fahasa` gồm `books.json`, `books.csv` và `covers/`. Đặt `BOOKS_DIR` nếu dùng vị trí khác. Các lệnh nhập chỉ dành cho người vận hành có quyền Docker local. `BOOKS_TEST_DB=book_qa_<chuỗi số>` dùng cho bản khôi phục đã migrate. Không đặt biến này khi làm việc với `bookstore`.

`books:preview` tương đương `books:import -- --dry-run`. Lệnh nhập tự kiểm tra nguồn, phân loại qua FastAPI và ghi theo transaction 25 cuốn. Khóa duy nhất là cặp nguồn và sourceId. Nếu gián đoạn, chạy lại cùng lệnh. Sách đã có checksum khớp được bỏ qua, kể cả khi quản trị đã thay đổi giá. Khi checksum nguồn thay đổi, lô dừng để kiểm tra. Xem lỗi tại `backups/books/*-errors.json`. Giữ riêng các tệp dump vì chúng chứa cả dữ liệu tài khoản và giao dịch.

`books:verify` đọc trực tiếp bản gốc lưu trong PostgreSQL, giải mã từng ảnh, kiểm tra checksum và dựng lại chỉ mục nội dung bằng AI Service. Tùy chọn `--with-source` đối chiếu thêm với dữ liệu trên đĩa. [Nhật ký kiểm thử và danh sách tệp](PROJECT_PROGRESS.md) ghi lại kết quả thực tế.

## Tài khoản, giỏ hàng và thanh toán COD

Bảng Tài khoản dẫn tới đăng nhập, đăng ký hoặc hồ sơ tại `/tai-khoan`. Giỏ hàng ở `/gio-hang`, thanh toán ở `/thanh-toan`. Giả định phí giao hàng là **0 đồng cho mọi đơn**. Tổng COD bằng tiền sách, như phép tính trong phiên bản trước.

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

Để thử một đơn COD, đăng nhập bằng `ban2@demo.test`, tìm **Mùa gió qua phố**, mở sách mã `S001` rồi thêm 2 cuốn vào giỏ. Với giá ban đầu, tổng là **160.000 đồng**. Nhập thông tin người nhận, chọn **Xác nhận đặt hàng** rồi mở **Đơn hàng** để xem lại.

Image API tạo Prisma Client khi build và chạy `prisma migrate deploy` trước khi lắng nghe. FastAPI nạp trọng số từ `ai/model.json` và xây ma trận TF-IDF ở yêu cầu đầu tiên. Khi danh mục đổi nội dung, dịch vụ tính lại ma trận. Giao diện dùng Vite chuyển tiếp đến Express. Docker chỉ công bố cổng web trên loopback.

**Kiểm tra nhanh sau khi mở.** Endpoint `health` kiểm tra Express. Endpoint `ready` đọc bảng sách trong PostgreSQL.

```powershell
cd C:\DATN_2\An_Nam_Book
curl.exe -i http://127.0.0.1:5173/api/health
curl.exe -i http://127.0.0.1:5173/api/ready
curl.exe http://127.0.0.1:5173/api/products/S001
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
- **Phạm vi triển khai.** Tiền là số nguyên VND. Các trạng thái đơn gồm chờ xác nhận, đã xác nhận, hoàn thành hoặc đã hủy. Tài khoản tự đăng ký luôn là khách. Bìa hiển thị tên và tác giả từ bản ghi sách.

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
