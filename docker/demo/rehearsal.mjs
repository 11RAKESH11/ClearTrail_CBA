import { execFile } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { compose, finished } from './compose.mjs';

const run = promisify(execFile);
const services = ['db', 'api', 'worker', 'proxy'];
const durationSeconds = Number(process.argv[2] ?? 7_200);
const endpoint = new URL(process.argv[3] ?? 'https://localhost:5493/api/v1/system/health');
if (!Number.isSafeInteger(durationSeconds) || durationSeconds < 1) {
  throw new Error('Provide a positive duration in seconds.');
}
if (endpoint.protocol !== 'https:' || endpoint.hostname !== 'localhost') {
  throw new Error('Use the verified localhost HTTPS endpoint of the demonstration.');
}

async function snapshot() {
  const child = compose(['ps', '-q', ...services], ['ignore', 'pipe', 'inherit']);
  const complete = finished(child);
  const chunks = [];
  for await (const chunk of child.stdout) chunks.push(chunk);
  await complete;
  const ids = Buffer.concat(chunks).toString().trim().split(/\s+/).filter(Boolean).sort();
  if (ids.length !== services.length) throw new Error('A demonstration service is missing.');
  const { stdout } = await run('docker', [
    'inspect',
    '--format',
    '{{.Id}} {{.RestartCount}} {{.State.Running}} {{.State.StartedAt}}',
    ...ids,
  ]);
  if (
    stdout
      .trim()
      .split(/\r?\n/)
      .some((row) => !row.includes(' true '))
  ) {
    throw new Error('A demonstration service stopped.');
  }
  return stdout.trim();
}

const baseline = await snapshot();
const started = performance.now();
const deadline = started + durationSeconds * 1_000;
let probes = 0;
for (;;) {
  const response = await fetch(endpoint, { signal: AbortSignal.timeout(10_000) });
  if (!response.ok || (await response.json()).status !== 'ok') {
    throw new Error(`The health probe failed at ${new Date().toISOString()}.`);
  }
  if ((await snapshot()) !== baseline)
    throw new Error('A demonstration service restarted or was replaced.');
  probes += 1;
  const remaining = deadline - performance.now();
  if (remaining <= 0) break;
  await delay(Math.min(15_000, remaining));
}
console.log(JSON.stringify({ durationSeconds, probes, completedAt: new Date().toISOString() }));
