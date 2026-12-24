import { defineConfig } from 'vite';
const lab = process.env.ASADOR_LAB;   // isolated dev server for automated captures: own cache, no hot reload
export default defineConfig({
  base: './',
  cacheDir: lab ? `node_modules/.vite-${lab}` : undefined,
  server: { host: true, port: 5173, ...(lab ? { hmr: false, watch: null } : {}) },
  worker: { format: 'es' },
  build: { target: 'es2022', chunkSizeWarningLimit: 3000, assetsInlineLimit: 0 },
});
