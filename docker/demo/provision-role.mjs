import { readFile } from 'node:fs/promises';
import pg from 'pg';

const { APP_DATABASE_PASSWORD, DATABASE_URL } = process.env;
if (!APP_DATABASE_PASSWORD || !DATABASE_URL) {
  process.stderr.write('Database provisioning credentials are missing.\n');
  process.exit(1);
}

const client = new pg.Client({ connectionString: DATABASE_URL });
try {
  await client.connect();
  await client.query('begin');
  await client.query(`do $$
    begin
      if not exists (select from pg_roles where rolname = 'cleartrail_app') then
        create role cleartrail_app nosuperuser nocreatedb nocreaterole noreplication nobypassrls noinherit;
      end if;
    end;
  $$`);
  const result = await client.query(
    `select format('alter role cleartrail_app login password %L', $1::text) as statement`,
    [APP_DATABASE_PASSWORD],
  );
  await client.query(result.rows[0].statement);
  await client.query(await readFile(new URL('./role-grants.sql', import.meta.url), 'utf8'));
  await client.query('commit');
  process.stdout.write('Demonstration database role configured.\n');
} catch (error) {
  const code = /^[A-Z0-9]{5}$/.test(error?.code ?? '') ? ` (${error.code})` : '';
  process.stderr.write(`Database role provisioning failed${code}.\n`);
  process.exitCode = 1;
} finally {
  await client.end();
}
