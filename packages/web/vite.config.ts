import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };

export default defineConfig({
  plugins: [react()],
  base: '/',
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  build: { target: 'es2021', sourcemap: false, chunkSizeWarningLimit: 900 },
  server: { port: 5173, proxy: { '/v1': { target: 'http://localhost:8787', ws: true } } },
});
