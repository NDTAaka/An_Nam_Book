import assert from 'node:assert/strict';
import { readFile, writeFile, rename, mkdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';

const source = 'https://diachiviet.com/wp-content/uploads/dvc/open-data/';
async function load(name, path) {
  if (path) return JSON.parse(await readFile(path, 'utf8'));
  const response = await fetch(source + name + '.json', { signal: AbortSignal.timeout(60000) });
  if (!response.ok) throw Error(name + ' HTTP ' + response.status);
  return response.json();
}
const [provinceFile, wardFile] = await Promise.all([load('tinh', process.argv[2]), load('xa', process.argv[3])]);
assert.equal(provinceFile.ngay, wardFile.ngay);
assert.equal(provinceFile.du_lieu_den, wardFile.du_lieu_den);
const provinces = new Map(), codes = new Set();
for (const row of provinceFile.dong) {
  assert.match(row.ma_tinh, /^\d{2}$/);
  assert.ok(row.ten_day_du && !provinces.has(row.ma_tinh));
  provinces.set(row.ma_tinh, { code: row.ma_tinh, name: row.ten_day_du, wardCount: row.so_don_vi_cap_xa, wards: [] });
}
for (const row of wardFile.dong) {
  assert.match(row.ma_xa, /^\d{5}$/);
  assert.ok(row.ten && provinces.has(row.ma_tinh) && !codes.has(row.ma_xa));
  codes.add(row.ma_xa);
  provinces.get(row.ma_tinh).wards.push({ code: row.ma_xa, name: row.ten });
}
assert.equal(provinces.size, 34);
assert.equal(codes.size, 3321);
for (const row of provinceFile.dong) assert.equal(provinces.get(row.ma_tinh).wards.length, row.so_don_vi_cap_xa);
const directory = new URL('../api/data/', import.meta.url);
await mkdir(directory, { recursive: true });
const tmp = new URL(randomUUID() + '.tmp', directory);
await writeFile(tmp, JSON.stringify({ source: provinceFile.nguon, officialSource: 'https://danhmuchanhchinh.nso.gov.vn/NghiDinh.aspx', license: provinceFile.giay_phep,
  version: provinceFile.ngay, effectiveThrough: provinceFile.du_lieu_den, provinces: [...provinces.values()] }, null, 2) + '\n');
await rename(tmp, new URL('administrative-units.json', directory));
console.log(provinceFile.ngay, provinces.size, 'tỉnh/thành,', codes.size, 'đơn vị cấp xã.');
