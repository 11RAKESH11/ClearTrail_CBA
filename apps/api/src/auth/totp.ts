import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * The 6-digit codes of an authenticator app (TOTP, RFC 6238). The server and the phone share a
 * secret. Both work out the code from that secret and the time, so nothing has to be sent.
 */
const STEP_SECONDS = 30;
const ISSUER = 'ClearTrail';
const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/** 160 random bits, the length that the standard recommends. */
export const newSecret = (): Buffer => randomBytes(20);

/** How many 30-second steps have passed since 1970. */
export const stepAt = (time: Date): number => Math.floor(time.getTime() / 1000 / STEP_SECONDS);

/** The code of one step. Apps support SHA-1 only, and its known weakness does not affect HMAC. */
export function codeFor(secret: Buffer, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const hash = createHmac('sha1', secret).update(counter).digest();
  const offset = hash[hash.length - 1]! & 0x0f;
  const number = hash.readUInt32BE(offset) & 0x7fffffff;
  return String(number % 1_000_000).padStart(6, '0');
}

/**
 * The step that a code belongs to, or null if the code is wrong. The step before and the step
 * after count too, because typing takes time and the clock of a phone can be slightly off.
 */
export function stepOf(secret: Buffer, code: string, now: Date): number | null {
  const current = stepAt(now);
  const typed = Buffer.from(code);
  const step = [current, current - 1, current + 1].find((candidate) => {
    const expected = Buffer.from(codeFor(secret, candidate));
    return typed.length === expected.length && timingSafeEqual(typed, expected);
  });
  return step ?? null;
}

/** The secret as letters and digits, for people who type it in instead of scanning (RFC 4648). */
export function toBase32(bytes: Buffer): string {
  const bits = [...bytes].map((byte) => byte.toString(2).padStart(8, '0')).join('');
  const groups = bits.match(/.{1,5}/g) ?? [];
  return groups.map((group) => BASE32[parseInt(group.padEnd(5, '0'), 2)]).join('');
}

/** What the QR code says: who the codes are for, and the secret. */
export function authenticatorUri(email: string, secret: Buffer): string {
  const account = `${ISSUER}:${encodeURIComponent(email)}`;
  return `otpauth://totp/${account}?secret=${toBase32(secret)}&issuer=${ISSUER}`;
}
