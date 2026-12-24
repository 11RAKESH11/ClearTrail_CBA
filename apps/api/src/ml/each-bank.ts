import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const PROCESSES = 4;

/**
 * Runs a script once for every simulated bank, each time in a process of its own and a few at a
 * time. The script gets `--bank <seed>` after its own arguments and answers with JSON on standard
 * output. The answers are returned in the order of the seeds.
 */
export async function forEachBank<T>(
  script: string,
  args: string[],
  seeds: string[],
): Promise<T[]> {
  const waiting = [...seeds.entries()];
  const results: T[] = [];
  const run = promisify(execFile);
  await Promise.all(
    Array.from({ length: PROCESSES }, async () => {
      for (let next = waiting.shift(); next; next = waiting.shift()) {
        const [position, seed] = next;
        const { stdout } = await run(
          process.execPath,
          [...process.execArgv, script, ...args, '--bank', seed],
          { maxBuffer: 50_000_000 },
        );
        results[position] = JSON.parse(stdout) as T;
      }
    }),
  );
  return results;
}
