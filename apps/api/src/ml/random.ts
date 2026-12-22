import { createHash } from 'node:crypto';

/** Repeatable random numbers. The same seed and stream name always give the same sequence. */
export function createRandom(seed: string, stream: string) {
  let state = createHash('sha256')
    .update(JSON.stringify([seed, stream]))
    .digest()
    .readUInt32LE();
  // Mulberry32: small, fast and good enough for simulation. Not for security use.
  function next() {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  }
  const between = (low: number, high: number) => low + next() * (high - low);
  const int = (low: number, high: number) => Math.floor(between(low, high + 1));
  const chance = (probability: number) => next() < probability;
  const pick = <T>(items: readonly T[]): T => {
    if (!items.length) throw new RangeError('Cannot pick from an empty list.');
    return items[int(0, items.length - 1)]!;
  };
  /** Log-normal value: mostly near the median, sometimes much larger. */
  const around = (median: number, spread: number) => {
    const normal = Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next());
    return median * Math.exp(spread * normal);
  };
  function shuffle<T>(items: readonly T[]): T[] {
    const copy = [...items];
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = int(0, i);
      [copy[i], copy[j]] = [copy[j]!, copy[i]!];
    }
    return copy;
  }
  return { between, int, chance, pick, around, shuffle };
}

export type Random = ReturnType<typeof createRandom>;
