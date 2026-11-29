import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  base: process.env.VITE_BASE || '/',
  plugins: [react(), tailwindcss()],
  optimizeDeps: { exclude: ['@electric-sql/pglite'] },
  build: { target: 'es2022' },
  assetsInclude: ['**/*.xlsx', '**/*.tar.gz'],
  server: { port: 5173, proxy: { '/api': 'http://localhost:8787' } },
});
