param([switch]$Benchmark)
$ErrorActionPreference = 'Stop'
$source = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$stamp = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
$project = "bookstoreqa$stamp"
$clean = Join-Path ([IO.Path]::GetTempPath()) $project
$testDb = "bookstore_test_$stamp"
$restoreDb = "bookstore_restore_$stamp"

function Copy-Source([string]$From, [string]$To) {
    New-Item -ItemType Directory -Path $To | Out-Null
    foreach ($entry in (Get-ChildItem -LiteralPath $From -Force)) {
        if ($entry.Name -in @('.git', 'node_modules', 'dist', '__pycache__', '.venv', '.env')) { continue }
        if ($entry.Name -like '.env.*' -and $entry.Name -ne '.env.example') { continue }
        $target = Join-Path $To $entry.Name
        if ($entry.PSIsContainer) {
            if ($entry.Attributes -band [IO.FileAttributes]::ReparsePoint) { continue }
            Copy-Source $entry.FullName $target
        } else {
            Copy-Item -LiteralPath $entry.FullName -Destination $target
        }
    }
}
function Compose {
    & docker compose --project-directory $clean --project-name $project @args
    if ($LASTEXITCODE -ne 0) { throw "Docker Compose báo lỗi ở bước $($args[0])." }
}
docker info --format '{{.ServerVersion}}'
if ($LASTEXITCODE -ne 0) { throw 'Cần Docker Engine đang chạy.' }
Copy-Source $source $clean
Push-Location $clean
try {
    & node scripts/setup-env.mjs
    if ($LASTEXITCODE -ne 0) { throw 'Không tạo được môi trường thử.' }
    # Cổng ngẫu nhiên để chạy song song với cửa hàng đang demo.
    $envFile = Join-Path $clean '.env'
    $text = [IO.File]::ReadAllText($envFile).Replace('DEV_WEB_PORT=5173','DEV_WEB_PORT=0')
    [IO.File]::WriteAllText($envFile,$text)
    Compose up -d --build --wait api web
    function Await-Store {
        $address = (Compose port web 5173).Trim()
        for ($i=0; $i -lt 90; $i++) {
            try { $r = Invoke-RestMethod -TimeoutSec 3 "http://$address/api/categories"; return } catch { Start-Sleep -Seconds 1 }
        }
        throw 'Web, migration hoặc PostgreSQL chưa sẵn sàng.'
    }
    Await-Store
    Compose exec -T db createdb -U bookstore $testDb
    Compose run --rm --no-deps api sh scripts/db-check.sh $testDb
    Compose exec -T api node api/prisma/seed.js --full
    Compose exec -T api node api/prisma/seed.js --full
    $countsSql = 'SELECT (SELECT count(*) FROM "Product"), (SELECT count(*) FROM "User"), (SELECT count(*) FROM "Event"), (SELECT count(*) FROM "Order")'
    function Counts([string]$Database) {
        $value = $countsSql | docker compose --project-directory $clean --project-name $project exec -T db psql -XAt -v ON_ERROR_STOP=1 -U bookstore -d $Database
        if ($LASTEXITCODE -ne 0) { throw 'Không lấy được số bản ghi.' }
        return $value.Trim()
    }
    if ((Counts 'bookstore') -notmatch '^200\|101\|5000\|\d+$') { throw 'Seed lặp sai số lượng.' }
    $rename = 'UPDATE "Product" SET name = ''Tên kiểm tra từ PostgreSQL'' WHERE id = ''S001'';'
    # Truyền Unicode qua stdin của docker trên Windows PowerShell.
    $OutputEncoding = [Text.UTF8Encoding]::new($false)
    $rename | docker compose --project-directory $clean --project-name $project exec -T db psql -v ON_ERROR_STOP=1 -U bookstore -d bookstore
    if ($LASTEXITCODE -ne 0) { throw 'Đổi tên sách thử thất bại.' }
    Compose exec -T ai python -m unittest test_ranker
    Compose --profile qa run --rm --build browser-test
    Compose exec -T api node scripts/evaluation.mjs --service
    Compose cp api:/app/reports/evaluation-sklearn.csv (Join-Path $source 'reports/evaluation-sklearn.csv')
    Compose stop ai redis
    Compose exec -T -e ISOLATED_CHECK=1 api node scripts/outage.mjs
    Compose up -d --wait
    function Fingerprint([string]$Database) {
        $tables = @('Category', 'Product', 'User', 'CartItem', 'Order', 'OrderItem', 'Event')
        $selects = foreach ($table in $tables) {
            'SELECT ''' + $table + ''' AS tbl, to_jsonb(item)::text AS contents FROM "' + $table + '" item'
        }
        $sql = "SELECT md5(string_agg(tbl || contents, '|' ORDER BY tbl, contents)) FROM (" + ($selects -join ' UNION ALL ') + ') rows_to_check;'
        $value = $sql | docker compose --project-directory $clean --project-name $project exec -T db psql -XAt -v ON_ERROR_STOP=1 -U bookstore -d $Database
        if ($LASTEXITCODE -ne 0) { throw 'Không đối chiếu được nội dung dữ liệu.' }
        return $value.Trim()
    }
    $before = Counts 'bookstore'
    $signature = Fingerprint 'bookstore'
    Compose restart db
    Compose up -d --wait db
    Compose restart api web redis ai
    Compose up -d --wait
    Await-Store
    if ((Counts 'bookstore') -ne $before -or (Fingerprint 'bookstore') -ne $signature) { throw 'Dữ liệu sau restart khác trước.' }
    Compose exec -T db pg_dump -U bookstore -Fc -f /tmp/verify.dump bookstore
    Compose exec -T db createdb -U bookstore $restoreDb
    Compose exec -T db pg_restore --exit-on-error -U bookstore -d $restoreDb /tmp/verify.dump
    if ((Counts $restoreDb) -ne $before -or (Fingerprint $restoreDb) -ne $signature) { throw 'Sai số bản ghi sau restore.' }
    if ($Benchmark) {
        Compose exec -T -e ISOLATED_BENCHMARK=1 api node scripts/benchmark.mjs
        Compose cp api:/app/reports/benchmark.json (Join-Path $source 'reports/benchmark.json')
    }
    Write-Output "PASS · project $project · số bản ghi sách|tài khoản|sự kiện|đơn: $before"
} finally {
    Pop-Location
    Write-Output "Bản sao thử: $clean"
    Write-Output "Dừng project thử: docker compose --project-directory `"$clean`" -p $project down"
}
