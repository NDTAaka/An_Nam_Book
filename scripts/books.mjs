import { spawn } from 'node:child_process';
import { mkdir, realpath, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { validate } from './books-source.mjs';

const [action, ...args] = process.argv.slice(2);
const dir = resolve('backups', 'books');
await mkdir(dir, { recursive: true });
const stamp = new Date().toISOString().replace(/\D/g, '');
const errors = [];
async function run() {
  if (!['validate', 'preview', 'verify', 'import'].includes(action))
    throw Error('Chọn lệnh nhập sách hợp lệ');
  const allowed = { validate: [], preview: [], import: ['--dry-run'], verify: ['--with-source'] };
  if (args.some((arg) => !allowed[action].includes(arg))) throw Error('Tùy chọn lệnh không được hỗ trợ.');
  const mode =
    action === 'import' && (args.includes('--dry-run') || process.env.npm_config_dry_run === 'true')
      ? 'preview'
      : action;
  const mounts = [];
  if (mode !== 'verify' || args.includes('--with-source')) {
    const root = await realpath(process.env.BOOKS_DIR || 'Data/fahasa');
    if (mode === 'validate') return validate(root);
    mounts.push('--volume', root + ':/input:ro');
  }
  const database = process.env.BOOKS_TEST_DB || 'bookstore';
  if (database !== 'bookstore' && !/^book_qa_\d+$/.test(database)) throw Error('Database thử không hợp lệ');
  const child = spawn(
    'docker',
    [
      'compose',
      'run',
      '--rm',
      '--no-deps',
      '-T',
      '--volume',
      resolve('scripts') + ':/app/scripts:ro',
      '--volume',
      resolve('api/src') + ':/app/api/src:ro',
      ...mounts,
      'api',
      'node',
      'scripts/books-db.mjs',
      mode,
      database,
      ...(mounts.length ? ['--source'] : []),
    ],
    { stdio: ['ignore', 'pipe', 'inherit'] },
  );
  let out = '';
  child.stdout.on('data', (b) => {
    process.stdout.write(b);
    out += b.toString();
  });
  const code = await new Promise((done, reject) => {
    child.once('error', reject);
    child.once('close', done);
  });
  for (const line of out.split('\n'))
    if (line.startsWith('BOOK_ERROR ')) errors.push(JSON.parse(line.slice(11)));
  if (code !== 0) throw Error('Lệnh ' + mode + ' không thành công');
}
try {
  await run();
} catch (e) {
  const file = resolve(dir, stamp + '-errors.json');
  await writeFile(file, JSON.stringify(e.errors || [...errors, { error: e.message }], null, 2));
  console.error(e.message, file);
  process.exitCode = 1;
}
