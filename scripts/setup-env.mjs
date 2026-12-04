import { randomBytes } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
const file = new URL('../.env', import.meta.url);
const example = await readFile(new URL('../.env.example', import.meta.url), 'utf8');
try {
  const text = example.replace(/^(JWT_SECRET|OTP_SECRET)=$/gm, (_, key) => key + '=' + randomBytes(32).toString('hex')).replace(/^POSTGRES_PASSWORD=$/m, 'POSTGRES_PASSWORD=' + randomBytes(20).toString('hex')).replace(
    /^DEMO_PASSWORD=$/m, 'DEMO_PASSWORD=' + randomBytes(10).toString('hex')).replace(/^DEMO_END=.*$/m, 'DEMO_END=' + new Date()
    .toISOString());
  await writeFile(file, text, { flag: 'wx', mode: 0o600 });
  console.log('Đã tạo .env. Dùng DEMO_PASSWORD trong tệp để đăng nhập.');
} catch (e) { if (e.code !== 'EEXIST') throw e;
  let contents = await readFile(file, 'utf8');
  for (const key of ['JWT_SECRET', 'OTP_SECRET']) {
    const empty = new RegExp('^' + key + '=[ \\t]*$', 'm');
    const present = new RegExp('^' + key + '=', 'm');
    if (present.test(contents) && !empty.test(contents)) continue;
    const line = key + '=' + randomBytes(32).toString('hex');
    contents = empty.test(contents) ? contents.replace(empty, line) : contents.trimEnd() + '\n' + line + '\n';
  }
  await writeFile(file, contents, { mode: 0o600 });
  console.log('Khóa xác thực đã sẵn sàng. Cấu hình hộp thư gửi trong .env.');
}
