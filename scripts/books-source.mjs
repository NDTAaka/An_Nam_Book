import { readdir, readFile, realpath } from 'node:fs/promises';
import { join, resolve, dirname } from 'node:path';
import { createHash } from 'node:crypto';
import Papa from 'papaparse';
import sharp from 'sharp';

export const checksum = (bytes) => createHash('sha256').update(bytes).digest('hex');
export const normalize = (value) => value.normalize('NFC').trim().replace(/\s+/gu, ' ');
export const columns = [
  'sourceId',
  'title',
  'author',
  'publisher',
  'supplier',
  'description',
  'coverPath',
  'sourceUrl',
  'sourceCoverUrl',
  'viocrImageId',
];
export function authors(credit) {
  // Keep organization names and suffixes intact. Preserve the original credit in the import record.
  const parts = normalize(credit).split(/(?!,\s*PhD\b),\s*| - |; | và /u);
  return [...new Set(parts.map((x) => x.trim()).filter(Boolean))];
}
export function signature(row) {
  return checksum(JSON.stringify(columns.map((key) => row[key])));
}
export async function inspect(bytes) {
  const image = sharp(bytes, { failOn: 'error', limitInputPixels: 25000000 });
  const { format, width, height } = await image.metadata();
  if (!['jpeg', 'png'].includes(format) || !width || !height) throw Error('Định dạng ảnh không hợp lệ');
  await image.raw().toBuffer();
  return { sha256: checksum(bytes), fileSize: bytes.length, width, height, mimeType: 'image/' + format };
}
export async function cover(root, row) {
  if (
    !/^covers\/fahasa_\d+\.(png|jpg|jpeg)$/u.test(row.coverPath) ||
    row.coverPath.split('/')[1].split('.')[0] !== row.sourceId
  )
    throw Error('Đường dẫn bìa không khớp mã');
  const path = await realpath(resolve(root, row.coverPath));
  if (dirname(path) !== join(await realpath(root), 'covers')) throw Error('Đường dẫn nằm ngoài bộ dữ liệu');
  return readFile(path);
}
const decode = (bytes) => new TextDecoder('utf-8', { fatal: true }).decode(bytes);
export async function validate(root) {
  const rows = JSON.parse(decode(await readFile(join(root, 'books.json'))));
  const csv = Papa.parse(decode(await readFile(join(root, 'books.csv'))), {
    header: true,
    skipEmptyLines: true,
    delimiter: ',',
  });
  if (
    !Array.isArray(rows) ||
    rows.length !== 1000 ||
    csv.errors.length ||
    csv.data.length !== rows.length ||
    csv.meta.fields.join() !== columns.join()
  )
    throw Error('Cần đúng 1.000 dòng JSON và CSV cùng cấu trúc');
  const seen = {},
    counts = {},
    results = [],
    errors = [];
  const files = new Set(await readdir(join(root, 'covers')));
  for (let i = 0; i < rows.length; i += 8) {
    const group = await Promise.all(
      rows.slice(i, i + 8).map(async (row, j) => {
        try {
          for (const key of columns) {
            const v = row[key];
            if (
              key === 'viocrImageId'
                ? !Number.isSafeInteger(v)
                : typeof v !== 'string' || !v.trim() || /[\0\uFFFD]/u.test(v)
            )
              throw Error('Thiếu hoặc lỗi Unicode ở ' + key);
            if (String(v).replaceAll('\r\n', '\n') !== csv.data[i + j][key]?.replaceAll('\r\n', '\n'))
              throw Error('CSV khác JSON ở ' + key);
          }
          if (!/^fahasa_\d+$/.test(row.sourceId) || !authors(row.author).length)
            throw Error('Mã hoặc tác giả không hợp lệ');
          for (const url of [row.sourceUrl, row.sourceCoverUrl]) {
            const { protocol, hostname } = new URL(url);
            if (protocol !== 'https:' || !/(^|\.)fahasa\.com$/i.test(hostname))
              throw Error('URL tham chiếu không hợp lệ');
          }
          const meta = await inspect(await cover(root, row));
          if (meta.mimeType !== (row.coverPath.endsWith('.png') ? 'image/png' : 'image/jpeg'))
            throw Error('Sai phần mở rộng');
          for (const [key, value] of Object.entries({
            sourceId: row.sourceId,
            title: normalize(row.title).toLowerCase(),
            sourceUrl: row.sourceUrl,
            viocrImageId: row.viocrImageId,
            sha256: meta.sha256,
            coverPath: row.coverPath,
          })) {
            const set = (seen[key] ??= new Set());
            if (set.has(value)) throw Error('Trùng ' + key);
            set.add(value);
          }
          files.delete(row.coverPath.split('/')[1]);
          const tag = meta.mimeType + ' ' + meta.width + 'x' + meta.height;
          counts[tag] = (counts[tag] || 0) + 1;
          return { row, meta, hash: signature(row) };
        } catch (e) {
          errors.push({ row: i + j + 1, sourceId: row?.sourceId, error: e.message });
        }
      }),
    );
    results.push(...group.filter(Boolean));
  }
  console.log(
    JSON.stringify({
      books: results.length,
      errors: errors.length,
      unreferenced: files.size,
      images: counts,
      bytes: results.reduce((n, v) => n + v.meta.fileSize, 0),
      authors: new Set(results.flatMap(({ row }) => authors(row.author))).size,
      publishers: new Set(rows.map((b) => b?.publisher)).size,
      suppliers: new Set(rows.map((b) => b?.supplier)).size,
    }),
  );
  if (errors.length) throw Object.assign(Error('Dữ liệu không hợp lệ'), { errors });
  return results;
}
