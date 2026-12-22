import { sql } from 'kysely';
import type { Db } from '../db/database';

const RealDate = globalThis.Date;
let current = RealDate.now();

/** A Date whose current time is the demonstration clock. Explicit timestamps are unaffected. */
class DemoDate extends RealDate {
  constructor(...args: unknown[]) {
    if (args.length) super(...(args as [number]));
    else super(current);
  }
  static override now() {
    return current;
  }
}

interface ClockColumn {
  table: string;
  column: string;
  original: string;
}

/**
 * Runs the application on a simulated clock, in this process and in the given database only.
 * Column defaults read the clock, so the audit chain is hashed over the simulated times.
 */
export async function startDemoClock(db: Db) {
  const { rows: columns } = await sql<ClockColumn>`
    select table_name as "table", column_name as "column", column_default as original
    from information_schema.columns
    where table_schema = 'public' and column_default in ('now()', 'clock_timestamp()')
  `.execute(db);
  await sql`create table demo_clock (at timestamptz not null)`.execute(db);
  await sql`insert into demo_clock values (clock_timestamp())`.execute(db);
  await sql`create function demo_now() returns timestamptz language sql stable as
    'select at from demo_clock'`.execute(db);
  for (const { table, column } of columns) {
    await sql`alter table ${sql.table(table)} alter column ${sql.ref(column)}
      set default demo_now()`.execute(db);
  }
  globalThis.Date = DemoDate as DateConstructor;

  return {
    async set(at: number) {
      current = at;
      await sql`update demo_clock set at = ${new RealDate(at).toISOString()}::timestamptz`.execute(
        db,
      );
    },
    now: () => current,
    async stop() {
      globalThis.Date = RealDate;
      for (const { table, column, original } of columns) {
        await sql`alter table ${sql.table(table)} alter column ${sql.ref(column)}
          set default ${sql.raw(original)}`.execute(db);
      }
      await sql`drop function demo_now()`.execute(db);
      await sql`drop table demo_clock`.execute(db);
    },
  };
}

export type DemoClock = Awaited<ReturnType<typeof startDemoClock>>;
