import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (/\/node_modules\/(?:@mui|@emotion|@popperjs)\//.test(id)) return 'ui';
          if (/\/node_modules\/(?:react|react-dom|react-router|scheduler)\//.test(id))
            return 'react';
          return undefined;
        },
      },
    },
  },
  server: {
    port: 5290,
    strictPort: true,
    // The browser talks only to the Vite origin; API calls are forwarded to Express.
    proxy: { '/api': 'http://localhost:3290' },
  },
  test: {
    environment: 'jsdom',
    maxWorkers: 2,
    testTimeout: 60_000,
    setupFiles: ['./src/test-setup.ts'],
  },
});
