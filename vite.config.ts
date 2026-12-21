import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fallBridge } from './fall-bridge.mjs';

export default defineConfig({
  plugins: [react(), fallBridge()],
  server: { host: '127.0.0.1', port: 3000, strictPort: true },
  preview: { host: '127.0.0.1', port: 3000, strictPort: true },
});
