import { defineConfig } from 'vite';
import { resolve } from 'node:path';
import { saveApi } from './plugins/saveApi.ts';

export default defineConfig({
  plugins: [saveApi()],
  server: {
    // The editor writes into public/data. Don't reload pages when that happens.
    watch: { ignored: ['**/public/data/**'] },
  },
  build: {
    rollupOptions: {
      input: {
        game: resolve(import.meta.dirname, 'index.html'),
        editor: resolve(import.meta.dirname, 'editor.html'),
      },
    },
  },
});
