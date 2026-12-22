import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const composeFile = fileURLToPath(new URL('../../docker-compose.demo.yml', import.meta.url));
const demoEnv =
  process.env.CLEARTRAIL_DEMO_ENV_FILE ??
  fileURLToPath(new URL('../../.env.demo', import.meta.url));

export function compose(args, stdio = 'inherit') {
  return spawn('docker', ['compose', '--env-file', demoEnv, '-f', composeFile, ...args], { stdio });
}

export function finished(child) {
  return new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', (status, signal) => {
      if (status === 0) resolve();
      else reject(new Error(`Docker Compose exited with ${status ?? signal}.`));
    });
  });
}

export async function dbQuery(sql) {
  const child = compose(
    [
      'exec',
      '-T',
      'db',
      'sh',
      '-ec',
      'exec psql -XAtq -v ON_ERROR_STOP=1 --username="$POSTGRES_USER" --dbname="$POSTGRES_DB" -c "$1"',
      'sh',
      sql,
    ],
    ['ignore', 'pipe', 'inherit'],
  );
  let output = '';
  child.stdout.setEncoding('utf8').on('data', (value) => {
    output += value;
  });
  await finished(child);
  return output.trim();
}
