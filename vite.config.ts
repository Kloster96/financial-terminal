import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  root: 'src/web',
  plugins: [react(), tailwindcss()],
  build: { outDir: '../../dist/web', emptyOutDir: true },
  server: {
    port: 5173,
    strictPort: true,
    // The API runs on the local server (npm run dev:server); same-origin from the browser's view.
    proxy: { '/api': { target: 'http://127.0.0.1:4280' } },
  },
});
