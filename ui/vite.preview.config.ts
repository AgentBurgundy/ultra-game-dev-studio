import { fileURLToPath } from 'url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Standalone preview build: renders the real App against mock Tauri data so the
// layout can be inspected in a browser. Not part of the shipped app bundle.
// Paths are pinned so the config works from any working directory.
export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  plugins: [react()],
  build: {
    outDir: 'preview-dist',
    emptyOutDir: true,
    rollupOptions: {
      input: fileURLToPath(new URL('./preview.html', import.meta.url)),
    },
  },
  preview: { port: 4174, strictPort: true },
});
