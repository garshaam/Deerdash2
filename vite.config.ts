import { defineConfig } from 'vite';

export default defineConfig({
  root: '.',
  publicDir: 'public',
  server: {
    port: 5190,
    strictPort: true,
    proxy: {
      '/health': 'http://127.0.0.1:9003',
      '/api': 'http://127.0.0.1:9003',
      '/auth': 'http://127.0.0.1:9003',
      '/maps': 'http://127.0.0.1:9003',
      '/ws': {
        target: 'ws://127.0.0.1:9003',
        ws: true,
      },
    },
  },
  preview: {
    port: 4190,
    strictPort: true,
  },
  build: {
    outDir: 'dist/client',
    emptyOutDir: true,
    sourcemap: true,
  },
});
