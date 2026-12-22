import { open, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { compose, dbQuery, finished } from './compose.mjs';

const filename = process.argv[2];

async function restore() {
  if (!filename) throw new Error('Provide a ClearTrail dump file.');
  const archive = resolve(filename);
  const file = await open(archive, 'r');
  try {
    const expected = await readFile(`${archive}.audit.json`, 'utf8')
      .then(JSON.parse)
      .catch((error) => {
        if (error.code !== 'ENOENT') throw error;
        return null;
      });
    const started = Date.now();
    await finished(compose(['up', '-d', '--wait', 'db']));
    const containsTables = await dbQuery(
      "select exists (select from pg_tables where schemaname = 'public')",
    );
    if (containsTables !== 'f') {
      throw new Error(
        'Restore requires an empty demonstration database. Use a new Compose project name.',
      );
    }
    await finished(
      compose(
        [
          'exec',
          '-T',
          'db',
          'sh',
          '-ec',
          'exec pg_restore --exit-on-error --single-transaction --no-owner --no-acl --username="$POSTGRES_USER" --dbname="$POSTGRES_DB"',
        ],
        [file.fd, 'inherit', 'inherit'],
      ),
    );
    const head = JSON.parse(
      await dbQuery(`
      with chain as (
        select chain_position, previous_hash, entry_hash,
          row_number() over (order by chain_position) as expected_position,
          lag(entry_hash, 1, repeat('0', 64)) over (order by chain_position) as expected_previous_hash,
          audit_entry_hash(event) as expected_entry_hash
        from audit_log as event
      )
      select json_build_object(
        'position', coalesce(max(chain_position), 0),
        'headHash', coalesce((select entry_hash from chain order by chain_position desc limit 1), repeat('0', 64)),
        'broken', count(*) filter (
          where chain_position <> expected_position or previous_hash <> expected_previous_hash
            or entry_hash <> expected_entry_hash
        )
      ) from chain;
    `),
    );
    if (
      head.broken !== 0 ||
      (expected && (head.position !== expected.position || head.headHash !== expected.headHash))
    ) {
      throw new Error('The restored audit chain failed verification.');
    }
    const seconds = ((Date.now() - started) / 1_000).toFixed(1);
    process.stdout.write(
      `Restored in ${seconds}s. Audit chain verifies through entry ${head.position}.\n`,
    );
  } finally {
    await file.close();
  }
}

try {
  await restore();
} catch (error) {
  process.stderr.write(`Restore failed: ${error.message}\n`);
  process.exitCode = 1;
}
