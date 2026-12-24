import { describe, expect, it } from 'vitest';
import { SecretBox } from '../src/auth/secret-box';
import { authenticatorUri, codeFor, newSecret, stepAt, stepOf, toBase32 } from '../src/auth/totp';

/** The secret that both standards use in their test values. */
const SECRET = Buffer.from('12345678901234567890');
const at = (seconds: number) => new Date(seconds * 1000);

describe('codes of an authenticator app', () => {
  it.each([
    [59, '94287082'],
    [1111111109, '07081804'],
    [1111111111, '14050471'],
    [1234567890, '89005924'],
    [2000000000, '69279037'],
    [20000000000, '65353130'],
  ])('matches the test value of RFC 6238 at %i seconds', (seconds, eightDigits) => {
    // The standard lists 8 digits. A 6-digit code is the end of the same number.
    expect(codeFor(SECRET, stepAt(at(seconds)))).toBe(eightDigits.slice(-6));
  });

  it('matches the ten test values of RFC 4226', () => {
    expect(Array.from({ length: 10 }, (_, step) => codeFor(SECRET, step))).toEqual([
      '755224',
      '287082',
      '359152',
      '969429',
      '338314',
      '254676',
      '287922',
      '162583',
      '399871',
      '520489',
    ]);
  });

  it('accepts the code of this step, the one before and the one after, and no other', () => {
    const now = at(1111111111);
    const step = stepAt(now);
    const accepted = [-3, -2, -1, 0, 1, 2, 3].filter(
      (away) => stepOf(SECRET, codeFor(SECRET, step + away), now) === step + away,
    );
    expect(accepted).toEqual([-1, 0, 1]);
  });

  it('refuses codes of another length and of another secret', () => {
    const now = at(1111111111);
    const code = codeFor(SECRET, stepAt(now));
    for (const wrong of ['', code.slice(1), `${code}0`, `０${code.slice(1)}`]) {
      expect(stepOf(SECRET, wrong, now)).toBeNull();
    }
    expect(stepOf(newSecret(), code, now)).toBeNull();
  });

  it('writes a secret in base32 like the examples of RFC 4648', () => {
    const examples = { f: 'MY', fo: 'MZXQ', foo: 'MZXW6', foob: 'MZXW6YQ', fooba: 'MZXW6YTB' };
    for (const [text, encoded] of Object.entries(examples)) {
      expect(toBase32(Buffer.from(text))).toBe(encoded);
    }
    expect(toBase32(newSecret())).toMatch(/^[A-Z2-7]{32}$/);
  });

  it('puts the account and the secret into the QR code', () => {
    expect(authenticatorUri('asha+1@demobank.test', SECRET)).toBe(
      'otpauth://totp/ClearTrail:asha%2B1%40demobank.test?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=ClearTrail',
    );
  });
});

describe('storing the secret', () => {
  const box = new SecretBox('a server secret of at least 32 characters');

  it('opens what it locked, and never writes the same text twice', () => {
    const first = box.lock(SECRET, 'asha');
    const second = box.lock(SECRET, 'asha');
    expect(box.open(first, 'asha')).toEqual(SECRET);
    expect(box.open(second, 'asha')).toEqual(SECRET);
    expect(second).not.toBe(first);
    expect(Buffer.from(first, 'base64').includes(SECRET)).toBe(false);
  });

  it('does not open for another owner, with another key or after a change', () => {
    const text = box.lock(SECRET, 'asha');
    expect(box.open(text, 'farhan')).toBeNull();
    expect(new SecretBox('another server secret of 32 characters').open(text, 'asha')).toBeNull();
    const bytes = Buffer.from(text, 'base64');
    bytes[bytes.length - 1]! ^= 1;
    expect(box.open(bytes.toString('base64'), 'asha')).toBeNull();
    expect(box.open(text.slice(0, 20), 'asha')).toBeNull();
    expect(box.open('', 'asha')).toBeNull();
  });
});
