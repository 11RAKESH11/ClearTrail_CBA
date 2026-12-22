import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

// Load the repository's .env if present. Existing environment variables take precedence.
const envFile = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../.env');
try {
  process.loadEnvFile(envFile);
} catch {
  // No .env file (for example in CI); rely on the environment.
}

const bool = z
  .enum(['true', 'false'])
  .default('true')
  .transform((v) => v === 'true');

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_PORT: z.coerce.number().int().positive().default(3290),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  DATABASE_URL: z.url(),
  WORKER_POLL_MS: z.coerce.number().int().positive().default(1000),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  APP_ORIGIN: z.url().default('http://localhost:5290'),
  COOKIE_SECURE: bool,
  TRUST_PROXY: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  LOGIN_IP_LIMIT: z.coerce.number().int().positive().default(30),
  REGISTER_IP_LIMIT: z.coerce.number().int().positive().default(10),
  DEMO_PASSWORD: z.string().min(15).optional(),
});

export type Config = z.infer<typeof schema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const result = schema.safeParse(env);
  if (!result.success) {
    const problems = result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid configuration: ${problems.join('; ')}`);
  }
  return result.data;
}
