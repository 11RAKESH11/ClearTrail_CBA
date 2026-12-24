import { createHash, randomBytes } from 'node:crypto';
import type { Role } from '@cleartrail/core';
import { jwtVerify, SignJWT, type JWTPayload } from 'jose';

export const ACCESS_TOKEN_SECONDS = 15 * 60;
export const SESSION_SECONDS = 8 * 60 * 60;
export const TICKET_SECONDS = 5 * 60;

const ISSUER = 'cleartrail';
const AUDIENCE = 'cleartrail-api';
const TICKET_AUDIENCE = 'cleartrail-second-step';

export interface AccessClaims {
  userId: string;
  familyId: string;
  role: Role;
}

/** Shows that the password was right, for the few minutes until the code is typed. */
export interface SecondStepTicket {
  userId: string;
  /** The sign-in that starts once the code is right. */
  familyId: string;
  /** The user's version. A changed password makes the ticket useless. */
  version: number;
}

export class TokenService {
  private readonly key: Uint8Array;

  constructor(secret: string) {
    this.key = new TextEncoder().encode(secret);
  }

  signAccess(claims: AccessClaims): Promise<string> {
    return new SignJWT({ sid: claims.familyId, role: claims.role })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(claims.userId)
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setIssuedAt()
      .setExpirationTime(`${ACCESS_TOKEN_SECONDS}s`)
      .sign(this.key);
  }

  /** Returns the claims, or null for any invalid, expired or tampered token. */
  async verifyAccess(token: string): Promise<{ userId: string; familyId: string } | null> {
    const payload = await this.verify(token, AUDIENCE);
    if (typeof payload?.sub !== 'string' || typeof payload.sid !== 'string') return null;
    return { userId: payload.sub, familyId: payload.sid };
  }

  /** The audience differs from that of an access token, so neither can be used as the other. */
  signTicket(ticket: SecondStepTicket): Promise<string> {
    return new SignJWT({ sid: ticket.familyId, version: ticket.version })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(ticket.userId)
      .setIssuer(ISSUER)
      .setAudience(TICKET_AUDIENCE)
      .setIssuedAt()
      .setExpirationTime(`${TICKET_SECONDS}s`)
      .sign(this.key);
  }

  async verifyTicket(token: string): Promise<SecondStepTicket | null> {
    const payload = await this.verify(token, TICKET_AUDIENCE);
    if (
      typeof payload?.sub !== 'string' ||
      typeof payload.sid !== 'string' ||
      typeof payload.version !== 'number'
    ) {
      return null;
    }
    return { userId: payload.sub, familyId: payload.sid, version: payload.version };
  }

  private async verify(token: string, audience: string): Promise<JWTPayload | null> {
    try {
      const options = { issuer: ISSUER, audience, algorithms: ['HS256'] };
      return (await jwtVerify(token, this.key, options)).payload;
    } catch {
      return null;
    }
  }
}

/** Opaque refresh token. Only its SHA-256 hash is stored. */
export function newRefreshToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashRefreshToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
