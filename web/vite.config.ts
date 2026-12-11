import { defineConfig } from 'vite';

export default defineConfig({
  clearScreen: false,
  server: { port: 5199, strictPort: true },
  build: { target: 'es2022', outDir: 'dist', emptyOutDir: true, chunkSizeWarningLimit: 1500 },
});
