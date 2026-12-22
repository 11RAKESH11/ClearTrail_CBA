import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { z } from 'zod';
import { FEATURE_VERSION } from './daily-features';
import { MODEL_VERSION } from './model-version';

const MODEL_FILE = new URL(`./model/${MODEL_VERSION}.json.gz`, import.meta.url);
const REASONS = 3;

const modelSchema = z.object({
  modelVersion: z.literal(MODEL_VERSION),
  featureVersion: z.literal(FEATURE_VERSION),
  columns: z.array(z.string()).min(1),
  typical: z.array(z.number()),
  mean: z.array(z.number()),
  spread: z.array(z.number().positive()),
  denominator: z.number().positive(),
  reference: z.array(z.number()).min(2),
  forest: z.object({
    starts: z.string(),
    split: z.string(),
    right: z.string(),
    value: z.string(),
  }),
});

export type Facts = Record<string, number | null>;

export interface ScoreReason {
  fact: string;
  /** Empty when there was too little history to calculate the fact. */
  value: number | null;
  /** The usual value in the training banks. */
  typical: number;
  /** How far the score would fall if this fact had its usual value. */
  effect: number;
}

export interface UnusualScore {
  score: number;
  /** Share of customer-days in the training banks with a lower score, from 0 to 100. */
  percentile: number;
  reasons: ScoreReason[];
}

/**
 * The approved Isolation Forest, exported by export_model.py. It gives advice only: its score is
 * never read by the rules, alerts or accounts.
 */
export class UnusualActivityModel {
  readonly columns: readonly string[];
  private readonly model;
  private readonly starts: Int32Array;
  private readonly split: Int8Array;
  private readonly right: Int32Array;
  private readonly value: Float32Array;

  constructor(file: Uint8Array) {
    const model = modelSchema.parse(JSON.parse(gunzipSync(file).toString('utf8')));
    this.model = model;
    this.columns = model.columns;
    const bytes = (text: string) => new Uint8Array(Buffer.from(text, 'base64')).buffer;
    this.starts = new Int32Array(bytes(model.forest.starts));
    this.split = new Int8Array(bytes(model.forest.split));
    this.right = new Int32Array(bytes(model.forest.right));
    this.value = new Float32Array(bytes(model.forest.value));
  }

  static load() {
    return new UnusualActivityModel(readFileSync(MODEL_FILE));
  }

  private scale(value: number, column: number) {
    const { mean, spread } = this.model;
    return Math.fround((Math.log1p(value) - mean[column]!) / spread[column]!);
  }

  /** Unusual days are separated from the rest in fewer steps, which gives a score nearer to 1. */
  private isolate(scaled: Float32Array) {
    let steps = 0;
    for (const start of this.starts) {
      let node = start;
      let column = this.split[node]!;
      while (column >= 0) {
        node = scaled[column]! <= this.value[node]! ? node + 1 : this.right[node]!;
        column = this.split[node]!;
      }
      steps += this.value[node]!;
    }
    return 2 ** (-steps / this.model.denominator);
  }

  private percentile(score: number) {
    const { reference } = this.model;
    let below = 0;
    let above = reference.length;
    while (below < above) {
      const middle = (below + above) >> 1;
      if (reference[middle]! < score) below = middle + 1;
      else above = middle;
    }
    return Math.min(100, (below / (reference.length - 1)) * 100);
  }

  score(facts: Facts): UnusualScore {
    const { typical } = this.model;
    const values = this.columns.map((column) => {
      const value = facts[column];
      if (value === undefined) throw new Error(`The model needs the fact ${column}.`);
      return value;
    });
    const scaled = Float32Array.from(values, (value, i) => this.scale(value ?? typical[i]!, i));
    const score = this.isolate(scaled);
    const reasons = values
      .map((value, i) => {
        const original = scaled[i]!;
        scaled[i] = this.scale(typical[i]!, i);
        const effect = score - this.isolate(scaled);
        scaled[i] = original;
        return { fact: this.columns[i]!, value, typical: typical[i]!, effect };
      })
      .filter(({ effect }) => effect > 0)
      .sort((a, b) => b.effect - a.effect)
      .slice(0, REASONS);
    return { score, percentile: this.percentile(score), reasons };
  }
}
