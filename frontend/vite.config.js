import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const frontendDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(frontendDir, '..');

export default defineConfig({
  root: frontendDir,
  publicDir: resolve(frontendDir, 'public'),
  cacheDir: resolve(repoRoot, 'node_modules/.vite'),
  plugins: [react()],
  build: {
    outDir: resolve(frontendDir, 'dist'),
    emptyOutDir: true,
  },
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
  preview: { host: '127.0.0.1', port: 4173, strictPort: true },
});
