import { defineConfig } from 'vitest/config';
import { testDatabaseUrl } from './test/test-database';

export default defineConfig({
  test: {
    environment: 'node',
    globalSetup: ['./test/global-setup.ts'],
    env: {
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      DATABASE_URL: testDatabaseUrl,
      JWT_SECRET: 'test-secret-that-is-at-least-32-characters-long',
    },
    // API tests share one database, so test files run one at a time.
    fileParallelism: false,
    // Signing in is slow on purpose, and more so on a busy laptop. This only stops a test that hangs.
    testTimeout: 30_000,
    include: ['src/**/*.test.ts', 'test/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: [
        'src/db/migrations/**',
        'src/qa/**',
        'src/**/*-cli.ts',
        'src/server.ts',
        'src/worker.ts',
      ],
      reporter: ['text', 'json-summary'],
      thresholds: {
        branches: 60,
        'src/banking/posting.ts': { branches: 80 },
      },
    },
  },
});
