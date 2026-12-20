import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const API_PROXY = {
  '/api': {
    target: 'http://127.0.0.1:3003',
    changeOrigin: true,
  },
  '/health': {
    target: 'http://127.0.0.1:3003',
    changeOrigin: true,
  },
};

export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 5175,
    strictPort: true,
    proxy: API_PROXY,
  },
  preview: {
    host: '127.0.0.1',
    port: 5175,
    strictPort: true,
    proxy: API_PROXY,
  },
});
