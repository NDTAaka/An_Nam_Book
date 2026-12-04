import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';

const root = fileURLToPath(new URL('../', import.meta.url));

export default defineConfig(({ mode }) => {
  const { API_PORT = '3001' } = loadEnv(mode, root, 'API_');
  return {
    server: {
      host: '127.0.0.1',
      port: 5173,
      strictPort: true,
      proxy: { '/api': `http://127.0.0.1:${API_PORT}` },
    },
  };
});
