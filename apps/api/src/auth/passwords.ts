import { hash, verify } from '@node-rs/argon2';

// Argon2id with the library defaults: 19 MiB memory, 2 iterations, 1 lane.
export function hashPassword(password: string): Promise<string> {
  return hash(password);
}

export async function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  try {
    return await verify(passwordHash, password);
  } catch {
    return false;
  }
}

// Verifying against a fixed hash when the email is unknown keeps response times similar,
// so timing does not reveal which emails are registered.
let dummyHash: Promise<string> | undefined;
export async function verifyDummy(password: string): Promise<void> {
  dummyHash ??= hash('cleartrail-timing-equaliser-password');
  await verifyPassword(await dummyHash, password);
}
