import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.test.ts'],
      reporter: ['text', 'json-summary'],
      thresholds: {
        'src/monitoring.ts': { branches: 80 },
        'src/network-rules.ts': { branches: 80 },
      },
    },
  },
});
