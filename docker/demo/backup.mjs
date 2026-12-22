import { randomUUID } from 'node:crypto';
import { mkdir, open, rename, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { compose, finished } from './compose.mjs';

const directory = resolve(
  process.argv[2] ?? fileURLToPath(new URL('../../backups', import.meta.url)),
);
const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
const archive = join(directory, `cleartrail-demo-${timestamp}-${randomUUID().slice(0, 8)}.dump`);
const sidecar = `${archive}.audit.json`;
const archiveTemporary = `${archive}.partial`;
const sidecarTemporary = `${sidecar}.partial`;

async function backup() {
  await mkdir(directory, { recursive: true });
  const session = compose(
    [
      'exec',
      '-T',
      'db',
      'sh',
      '-ec',
      'exec psql -XAtq -v ON_ERROR_STOP=1 --username="$POSTGRES_USER" --dbname="$POSTGRES_DB"',
    ],
    ['pipe', 'pipe', 'inherit'],
  );
  const completed = finished(session);
  // Observe failures even if psql exits before returning the snapshot.
  void completed.catch(() => {});
  session.stdin.on('error', () => {});
  const lines = createInterface({ input: session.stdout });
  try {
    session.stdin.write(`begin isolation level repeatable read read only;
      select json_build_object(
        'snapshot', pg_export_snapshot(),
        'exportedAt', clock_timestamp(),
        'position', coalesce((select chain_position from audit_log order by chain_position desc limit 1), 0),
        'headHash', coalesce((select entry_hash from audit_log order by chain_position desc limit 1), repeat('0', 64))
      );
    `);
    const { value } = await lines[Symbol.asyncIterator]().next();
    if (!value) throw new Error('PostgreSQL did not export a valid backup snapshot.');
    const { snapshot, ...head } = JSON.parse(value);
    const file = await open(archiveTemporary, 'wx', 0o600);
    try {
      await finished(
        compose(
          [
            'exec',
            '-T',
            'db',
            'sh',
            '-ec',
            'exec pg_dump --format=custom --no-owner --no-acl --username="$POSTGRES_USER" --dbname="$POSTGRES_DB" --snapshot="$1"',
            'sh',
            snapshot,
          ],
          ['ignore', file.fd, 'inherit'],
        ),
      );
    } finally {
      await file.close();
    }
    await writeFile(sidecarTemporary, `${JSON.stringify(head, null, 2)}\n`, {
      mode: 0o600,
      flag: 'wx',
    });
    await rename(archiveTemporary, archive);
    await rename(sidecarTemporary, sidecar);
    process.stdout.write(`Backup: ${archive}\nAudit checkpoint: ${sidecar}\n`);
  } finally {
    lines.close();
    if (!session.stdin.destroyed) session.stdin.end('rollback;\n');
    await completed;
  }
}

try {
  await backup();
} catch (error) {
  process.stderr.write(`Backup failed: ${error.message}\n`);
  process.exitCode = 1;
} finally {
  await Promise.all([rm(archiveTemporary, { force: true }), rm(sidecarTemporary, { force: true })]);
}
