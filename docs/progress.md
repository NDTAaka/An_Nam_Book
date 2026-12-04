# Nhật ký dự án

## Buổi 01 · 21/11/2026

- Khởi tạo React/Vite trong `web/`, Express trong `api/` và dành sẵn `ai/`. Dùng npm workspaces để cài cả hai ứng dụng từ một lockfile.
- Đã nhận HTTP 200 và `{"status":"ok"}` từ Express và qua proxy. Khi dừng Express, kết nối trực tiếp bị từ chối và proxy trả 500. Sau khi khởi động lại, cả hai đường gọi trả 200.
- Đã chạy bản React với API thật trong DOM mô phỏng, kiểm tra thông báo tiếng Việt và nút **Kiểm tra lại** ở cả trạng thái có và mất kết nối. Edge bị chặn quyền khởi tạo tiến trình hiển thị. Vite CLI cũng gặp `spawn EPERM` khi gọi esbuild. Đã đóng gói JSX/CSS bằng esbuild CLI và phục vụ bằng Vite với cấu hình proxy của dự án. README ghi cả lệnh chạy chuẩn và cách tái hiện trong môi trường bị hạn chế.
- Buổi 02 bắt đầu dựng PostgreSQL, cấu hình Prisma trong `api/` và kiểm tra kết nối cơ sở dữ liệu.

## Phiên triển khai tám mốc · 21/11/2026

Khi bắt đầu, cả cổng 3001 và proxy 5173 của Buổi 01 trả 200 với `{"status":"ok"}`. React chỉ đọc endpoint health. Thư mục chưa có Git, Prisma, dữ liệu sách hoặc Docker Compose.

| Mốc | Kết quả trong mã nguồn | Phép thử đã chạy và việc cần xác minh tiếp |
| --- | --- | --- |
| 1 – Danh mục | Migration PostgreSQL, Category/Product, seed cơ sở 10 sách thuộc 5 thể loại, tìm kiếm, lọc và chi tiết React. | Bộ sinh dữ liệu đạt trong `npm test`. HTTP Express với bộ đọc dữ liệu thử trả 200 cho danh mục/chi tiết và 404 cho mã sai. Cần chạy migration, seed hai lần, đổi tên qua SQL và tải lại trong Chromium. |
| 2 – Tài khoản và giỏ | Cookie phiên, scrypt, đăng nhập/đăng xuất/đăng ký, quản trị sách và tồn kho, giỏ riêng từng user. | Thử hash và đối chiếu mật khẩu đạt. Kiểm tra middleware Express với dữ liệu thử cho 401 khi đọc giỏ chưa đăng nhập, 403 khi khách vào quản trị. Cần xác nhận giỏ 160.000 đồng sau reload trên PostgreSQL. |
| 3 – COD | Khóa giỏ, đơn giá lúc mua, trừ tồn có điều kiện, mã yêu cầu duy nhất, hủy có khóa và purchase trong giao dịch. | Đã kiểm tra cú pháp. Các ca hai khách mua cuốn cuối, gửi đồng thời cùng mã, rollback nhiều dòng, đọc chéo đơn và hoàn kho một lần nằm trong `scripts/integration.mjs`. Chưa chạy các ca này trên DB. |
| 4 – Hành vi và phổ biến | Seed đầy đủ, phiên 30 phút, eventId, impression trong vùng nhìn, click tham chiếu impression, phổ biến theo phiên mua 30 ngày. | `npm test` xác nhận 200 sách, 100 hồ sơ khách, 5.000 mã sự kiện khác nhau, seed tái lập, liên kết click và ngưỡng đổi phiên. Cần chạy seed vào DB và kiểm tra thao tác trình duyệt. |
| 5 – Cá nhân hóa | FastAPI xếp hạng cosine theo TF-IDF, Node lọc/bù sách, lời giải thích theo tương tác nguồn và fallback khi AI lỗi. | Bản tham chiếu trên toàn bộ lịch sử seed xếp S011 đầu cho An và S007 đầu cho Minh. Chưa chạy scikit-learn tại máy này. Bài thử Python và script chạy khi dừng container nằm trong `ai/test_ranker.py` và `scripts/outage.mjs`. |
| 6 – Cache và báo cáo | Khóa cache theo người dùng, revision và model, TTL 600 giây, kiểm tra lại sách. Dashboard ngày Việt Nam, phễu, CTR, top sách và sự kiện gần nhất. | Bộ thử độc lập cho 10/4/2 phiên → 20%, 3/20 impression có click → 15% dù nhấp lặp. Ngày rỗng, phiên qua nửa đêm và lọc ứng viên cũ đạt. Cần xác nhận bằng API, PostgreSQL và Redis. |
| 7 – Đánh giá | Tách theo thời gian, chọn cấu hình trên validation, khóa trước test, xuất CSV và bộ đo tải 10 người. | `npm run evaluate` đã xuất `reports/evaluation-reference.csv`. Ba cấu hình hòa trên 53 người ở validation, chọn 1/3/5 theo thứ tự khai báo. Trên 54 người ở test, phổ biến HR/NDCG 0,129630/0,090607 và TF-IDF tham chiếu 0,314815/0,227258. Chưa có CSV scikit-learn, p95 hoặc tỷ lệ lỗi tải. |
| 8 – Bàn giao | Compose năm dịch vụ, README, kịch bản bảo vệ và script tạo bản sao mã nguồn sạch, DB thử, kiểm tra restart và phục hồi bản sao. | `docker compose --profile qa config --quiet` đạt. `docker compose up -d --build` và `scripts/verify.ps1 -Benchmark` dừng trước bước tạo container vì thiếu pipe Docker Engine. Chưa nghiệm thu demo đầu cuối. |

**Môi trường.** Windows, Node 24.12.0, npm 11.6.2, Docker CLI 29.1.3 và Compose 2.40.3. Khởi động Docker Desktop gặp lỗi quyền ghi log và timeout. Cả hai context Docker đều chưa có engine. Registry npm bị chặn, cache thiếu Prisma. Python trong PATH là shortcut, bản Python đi kèm LLVM bị Application Control chặn. Build Vite chuẩn gặp `spawn EPERM`. Đã đóng gói JSX/CSS bằng `npm.cmd exec -- esbuild src/main.jsx --bundle --minify --format=esm --outdir=dist` trong `web/`. Giao diện cửa hàng chưa được xác minh trực quan với DB thật.

**Bước tiếp theo.** Từ thư mục gốc, trên máy có Docker Engine Linux đang chạy, thực hiện hướng dẫn khởi động trong README rồi chạy `scripts/verify.ps1 -Benchmark`. Đối chiếu CSV scikit-learn, số đo tải thực tế và kịch bản bảo vệ trước khi chốt nghiệm thu.

**Kiểm tra từ bản sao sạch trong phiên này.** Đã sao chép mã nguồn sang thư mục tạm, loại `.env`, `dist` và `node_modules`. Lockfile gốc cài được 84 package từ cache bằng `npm ci --offline --ignore-scripts`. Cả 8 phép thử độc lập đạt, esbuild đóng gói được frontend, Compose đọc được profile QA và CSV sinh lại có cùng SHA-256 với bản lưu trong repo. Phép thử này chỉ cài các workspace gốc.

Đã render thẻ S001 bằng React trên Node và kiểm tra tên sách, giá 80.000 đồng, liên kết chi tiết. Edge headless thoát trước khi dựng DOM với lỗi Windows `Access is denied (0x5)`. Chạy API mới trực tiếp dừng ở `ERR_MODULE_NOT_FOUND` cho `@prisma/client`, cài gói này từ cache trả `ENOTCACHED`. Hai tiến trình health/preview cũ của Buổi 01 đã dừng. Địa chỉ cửa hàng trong README dùng cổng 8080 của Compose sau khi dựng thành công.

## Chạy lại kiểm thử · 23/11/2026

- `npm.cmd test` đạt 8/8. `npm.cmd run evaluate` xuất lại CSV tham chiếu trên 54 người. Sáu phép gọi HTTP tới Express dùng bộ đọc dữ liệu thử đạt, gồm health, danh mục, chi tiết S001, mã sai (404), giỏ chưa đăng nhập (401) và khách vào quản trị (403).
- `docker compose --profile qa config --quiet` đạt. `npm.cmd run build` dừng ở `spawn EPERM` khi Vite gọi esbuild. Chạy esbuild CLI trực tiếp đã đóng gói được JS và CSS vào thư mục tạm.
- `docker desktop start --timeout 40` báo lỗi quyền ghi log và hết thời gian chờ. `.\scripts\verify.ps1 -Benchmark` dừng ở bước kiểm tra engine trước khi tạo project thử. API native cũng còn thiếu Prisma và registry từ chối kết nối. Khi `docker info` có phần Server, chạy lại script này từ thư mục gốc để kiểm tra COD trên PostgreSQL, trình duyệt, FastAPI, Redis, khôi phục dữ liệu và p95.
- Đã cập nhật README với 5 bước chạy bằng PowerShell, từ kiểm tra Docker Engine đến đăng nhập, đặt thử COD và mở lại dự án. Đã đối chiếu các lệnh với cấu hình và script seed. `docker compose config --quiet` thành công; nghiệm thu đầu cuối vẫn chờ engine.
