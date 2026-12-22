import { describe, expect, it } from 'vitest';
import { passwordProblem } from './password';

describe('passwordProblem', () => {
  it('accepts a 15-character passphrase with no special rules', () => {
    expect(passwordProblem('correct horse b')).toBeNull();
  });

  it('rejects 14 characters', () => {
    expect(passwordProblem('a'.repeat(14))).toMatch(/at least 15/);
  });

  it('counts code points, so emoji count once each', () => {
    expect(passwordProblem('😀'.repeat(14))).toMatch(/at least 15/);
    expect(passwordProblem('😀'.repeat(15))).toBeNull();
  });

  it('accepts 128 and rejects 129 characters', () => {
    expect(passwordProblem('a'.repeat(128))).toBeNull();
    expect(passwordProblem('a'.repeat(129))).toMatch(/no more than/);
  });

  it('rejects only spaces', () => {
    expect(passwordProblem(' '.repeat(20))).toMatch(/only spaces/);
  });
});
