import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';

const root = fileURLToPath(new URL('../', import.meta.url));

export default defineConfig(({ mode }) => {
  const { API_PORT = '3001' } = loadEnv(mode, root, 'API_');
  return {
    server: {
      fs: { deny: ['.env','.env.*','*.{crt,pem}','**/.git/**','**/[Dd]ata/**','**/backups/**','**/books.{json,csv}'] },
      host: '127.0.0.1',
      port: 5173,
      strictPort: true,
      watch: { usePolling: process.env.VITE_FS_POLLING === '1' },
      proxy: { '/api': { target: process.env.API_ORIGIN || `http://127.0.0.1:${API_PORT}`, xfwd: true } },
    },
  };
});
