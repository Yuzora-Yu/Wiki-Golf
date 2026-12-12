import { defineConfig } from 'vite';
export default defineConfig({
  base: './',
  server: {
    port: 5188,
    strictPort: true,
    proxy: { '/api': { target: 'http://127.0.0.1:8787', ws: true } },
  },
  build: { target: 'es2022' },
});
