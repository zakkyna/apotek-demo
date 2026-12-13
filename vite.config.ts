import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

// Satu file index.html (semua JS/CSS inline) supaya mudah di-cache service worker
// dan mudah dipublikasikan sebagai satu halaman demo.
export default defineConfig({
  base: './',
  plugins: [react(), viteSingleFile()],
  build: { target: 'es2020', chunkSizeWarningLimit: 4000 },
});
