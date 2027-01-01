import { spawn, execFileSync } from 'node:child_process';
import { open, mkdir, realpath, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { validate } from './books-source.mjs';

const [action, ...args] = process.argv.slice(2);
const database = process.env.BOOKS_TEST_DB || 'bookstore';
const stamp = new Date().toISOString().replace(/\D/g, '');
const dir = resolve('backups', 'books');
const errors = [];
const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8', windowsHide: true }).trim();
const dbCmd = ['compose', 'exec', '-T', 'db'];

function localOnly() {
  if (database !== 'bookstore' && !/^book_qa_\d+$/.test(database)) throw Error('Database thử không hợp lệ');
  const host =
    process.env.DOCKER_HOST || docker('context', 'inspect', '--format', '{{.Endpoints.docker.Host}}');
  if (!/^(npipe:\/\/\/+\.\/pipe\/docker|unix:\/\/\/)/i.test(host)) throw Error('Yêu cầu Docker local');
  const name = docker(
    ...dbCmd,
    'psql',
    '-XAt',
    '-U',
    'bookstore',
    '-d',
    database,
    '-c',
    'SELECT current_database()',
  );
  if (name !== database) throw Error('Sai database PostgreSQL');
}

async function backup() {
  await mkdir(dir, { recursive: true });
  const path = resolve('backups', database + '-' + stamp + '.dump');
  const dump = await open(path, 'wx', 0o600);
  try {
    // Keep binary output out of PowerShell's text pipeline.
    execFileSync('docker', [...dbCmd, 'pg_dump', '-Fc', '-U', 'bookstore', '-d', database], {
      stdio: ['ignore', dump.fd, 'inherit'],
    });
    await dump.sync();
  } finally {
    await dump.close();
  }
  const file = await open(path, 'r');
  try {
    const { size } = await file.stat();
    if (size < 1024) throw Error('Tệp sao lưu quá nhỏ');
    execFileSync('docker', [...dbCmd, 'pg_restore', '--exit-on-error', '--file=/dev/null'], {
      stdio: [file.fd, 'ignore', 'inherit'],
    });
    console.log('Đã đọc lại toàn bộ bản sao lưu', path, size, 'bytes');
    return path;
  } finally {
    await file.close();
  }
}

async function run() {
  const allowed = {
    validate: [],
    preview: [],
    import: ['--dry-run'],
    verify: ['--with-source'],
    rollback: [],
  };
  if (!Object.hasOwn(allowed, action) || args.some((a) => !allowed[action].includes(a)))
    throw Error('Lệnh hoặc tùy chọn không được hỗ trợ.');
  const mode =
    action === 'import' && (args.includes('--dry-run') || process.env.npm_config_dry_run === 'true')
      ? 'preview'
      : action;
  const mounts = [];
  if (mode !== 'rollback') {
    const root = await realpath(process.env.BOOKS_DIR || 'Data/Fahasa');
    if (mode === 'validate') return validate(root);
    mounts.push('--volume', root + ':/input:ro');
  }
  localOnly();
  const dump = ['import', 'rollback'].includes(mode) ? await backup() : null;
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
      stamp,
    ],
    { stdio: ['ignore', 'pipe', 'inherit'] },
  );
  let out = '';
  child.stdout.setEncoding('utf8').on('data', (b) => {
    process.stdout.write(b);
    out += b;
  });
  const code = await new Promise((done, reject) => {
    child.once('error', reject);
    child.once('close', done);
  });
  for (const line of out.split('\n'))
    if (line.startsWith('BOOK_ERROR ')) errors.push(JSON.parse(line.slice(11)));
  if (dump)
    await writeFile(
      resolve(dir, stamp + '-' + mode + '.json'),
      JSON.stringify({ database, dump, code, output: out.trim().split('\n') }, null, 2),
    );
  if (code !== 0) throw Error('Lệnh ' + mode + ' không thành công');
  if (mode === 'verify' && database === 'bookstore') {
    const { verifyHttp } = await import('./books-http.mjs');
    await verifyHttp();
  }
}
try {
  await run();
} catch (e) {
  await mkdir(dir, { recursive: true });
  const file = resolve(dir, stamp + '-errors.json');
  await writeFile(file, JSON.stringify(e.errors || [...errors, { error: e.message }], null, 2));
  console.error(e.message, file);
  process.exitCode = 1;
}
