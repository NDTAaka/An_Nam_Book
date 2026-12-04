import { randomBytes } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
const file = new URL('../.env', import.meta.url);
const example = await readFile(new URL('../.env.example', import.meta.url), 'utf8');
try {
  const text = example.replace(/^POSTGRES_PASSWORD=$/m, 'POSTGRES_PASSWORD=' + randomBytes(20).toString('hex')).replace(
    /^DEMO_PASSWORD=$/m, 'DEMO_PASSWORD=' + randomBytes(10).toString('hex')).replace(/^DEMO_END=.*$/m, 'DEMO_END=' + new Date()
    .toISOString());
  await writeFile(file, text, { flag: 'wx', mode: 0o600 });
  console.log('Đã tạo .env. Dùng DEMO_PASSWORD trong tệp để đăng nhập.');
} catch (e) { if (e.code !== 'EEXIST') throw e;
  console.log('Đã có .env. Kiểm tra các biến trong .env.example trước khi chạy.'); }
