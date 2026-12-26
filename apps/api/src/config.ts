import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PASSWORD_MIN_LENGTH, passwordProblem } from '@cleartrail/core';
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

const onThisComputer = (origin: string) =>
  ['localhost', '127.0.0.1'].includes(new URL(origin).hostname);

const settings = z.object({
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
  DEMO_PASSWORD: z.string().min(1).optional(),
  // Where the five main demonstration users sign in. The others keep their address.
  DEMO_CUSTOMER_EMAIL: z.email().default('asha@demobank.test'),
  DEMO_TELLER_EMAIL: z.email().default('teller@demobank.test'),
  DEMO_INVESTIGATOR_EMAIL: z.email().default('investigator@demobank.test'),
  DEMO_SUPERVISOR_EMAIL: z.email().default('supervisor@demobank.test'),
  DEMO_ADMIN_EMAIL: z.email().default('admin@demobank.test'),
});

// Everybody who can reach the application could try an easy password, so it must stay local.
const schema = settings.refine(
  ({ APP_ORIGIN, DEMO_PASSWORD }) =>
    !DEMO_PASSWORD || onThisComputer(APP_ORIGIN) || !passwordProblem(DEMO_PASSWORD),
  {
    path: ['DEMO_PASSWORD'],
    message: `needs ${PASSWORD_MIN_LENGTH} characters, unless APP_ORIGIN is on localhost`,
  },
);

export type Config = z.infer<typeof schema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const result = schema.safeParse(env);
  if (!result.success) {
    const problems = result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid configuration: ${problems.join('; ')}`);
  }
  return result.data;
}
