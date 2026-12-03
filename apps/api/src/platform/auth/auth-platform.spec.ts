import { generateKeyPairSync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../config/load-config.js';
import { DomainError } from '../http/domain-error.js';
import { RateLimiter } from './rate-limiter.js';
import { TokenService } from './token.service.js';

const DB = { DATABASE_URL: 'postgres://u:p@localhost:5433/db', NODE_ENV: 'test' };

function tokenService(pem?: string) {
  return new TokenService(loadConfig({ ...DB, ...(pem && { AUTH_JWT_PRIVATE_KEY: pem }) }));
}

function ed25519Pem(): string {
  return generateKeyPairSync('ed25519')
    .privateKey.export({ type: 'pkcs8', format: 'pem' })
    .toString();
}

const USER = {
  id: '0190f0a0-0000-7000-8000-000000000001',
  role: 'CUSTOMER' as const,
  sessionId: 'fam-1',
};

async function codeOf(promise: Promise<unknown>): Promise<string | undefined> {
  try {
    await promise;
    return undefined;
  } catch (error) {
    return error instanceof DomainError ? error.code : 'NOT_A_DOMAIN_ERROR';
  }
}

describe('TokenService', () => {
  it('round-trips the user identity through a signed token', async () => {
    const tokens = tokenService(ed25519Pem());
    const token = await tokens.signAccessToken(USER);
    await expect(tokens.verifyAccessToken(token)).resolves.toEqual(USER);
  });

  it('rejects tokens signed with a different key', async () => {
    const issuer = tokenService(ed25519Pem());
    const verifier = tokenService(ed25519Pem());
    const token = await issuer.signAccessToken(USER);
    expect(await codeOf(verifier.verifyAccessToken(token))).toBe('UNAUTHENTICATED');
  });

  it('rejects tampered payloads', async () => {
    const tokens = tokenService(ed25519Pem());
    const [header, payload, signature] = (await tokens.signAccessToken(USER)).split('.');
    const forged = JSON.parse(Buffer.from(payload!, 'base64url').toString()) as Record<
      string,
      unknown
    >;
    forged.role = 'PLATFORM_ADMIN';
    const tampered = [
      header,
      Buffer.from(JSON.stringify(forged)).toString('base64url'),
      signature,
    ].join('.');
    expect(await codeOf(tokens.verifyAccessToken(tampered))).toBe('UNAUTHENTICATED');
  });

  it('rejects the "none" algorithm and garbage', async () => {
    const tokens = tokenService(ed25519Pem());
    const unsigned = [
      Buffer.from(JSON.stringify({ alg: 'none', typ: 'at+jwt' })).toString('base64url'),
      Buffer.from(JSON.stringify({ sub: USER.id, role: 'PLATFORM_ADMIN', sid: 'x' })).toString(
        'base64url',
      ),
      '',
    ].join('.');
    expect(await codeOf(tokens.verifyAccessToken(unsigned))).toBe('UNAUTHENTICATED');
    expect(await codeOf(tokens.verifyAccessToken('garbage'))).toBe('UNAUTHENTICATED');
  });

  it('works with an ephemeral key when none is configured (development/test)', async () => {
    const tokens = tokenService();
    await expect(tokens.verifyAccessToken(await tokens.signAccessToken(USER))).resolves.toEqual(
      USER,
    );
  });

  it('refuses non-Ed25519 keys', () => {
    const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 })
      .privateKey.export({ type: 'pkcs8', format: 'pem' })
      .toString();
    expect(() => tokenService(rsa)).toThrow(/Ed25519/);
  });
});

describe('RateLimiter', () => {
  it('allows up to the limit within a window, then blocks until it resets', () => {
    let now = 0;
    const limiter = new RateLimiter(() => now);
    const results = Array.from({ length: 4 }, () => limiter.hit('k', 3, 60_000));
    expect(results.map((r) => r.allowed)).toEqual([true, true, true, false]);
    expect(results[3]?.retryAfterSeconds).toBe(60);

    now = 30_000;
    expect(limiter.hit('k', 3, 60_000)).toMatchObject({ allowed: false, retryAfterSeconds: 30 });

    now = 60_000;
    expect(limiter.hit('k', 3, 60_000)).toMatchObject({ allowed: true, remaining: 2 });
  });

  it('keeps separate counters per key', () => {
    const limiter = new RateLimiter(() => 0);
    limiter.hit('a', 1, 1000);
    expect(limiter.hit('a', 1, 1000).allowed).toBe(false);
    expect(limiter.hit('b', 1, 1000).allowed).toBe(true);
  });

  it('prunes expired buckets so memory stays bounded', () => {
    let now = 0;
    const limiter = new RateLimiter(() => now);
    for (let i = 0; i < 999; i++) limiter.hit(`ip-${i}`, 5, 1000);
    expect(limiter.size).toBe(999);
    now = 5000;
    limiter.hit('trigger', 5, 1000); // 1,000th operation prunes
    expect(limiter.size).toBe(1);
  });
});
