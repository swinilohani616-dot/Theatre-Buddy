import { createPublicKey, generateKeyPairSync, sign as cryptoSign } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { ticketQrInfo, ticketQrPng, ticketQrSvg } from './qr.js';
import { packUuid, TicketSigner, unpackUuid, type TicketClaims } from './ticket-signer.js';

const CLAIMS: TicketClaims = {
  ticketId: '0193b2a4-7c1e-7a3b-9f00-1234567890ab',
  showId: '0193b2a4-0000-7000-8000-00000000beef',
  seatLabel: 'G9',
  bookingRef: 'TB7K3M9Q',
  issuedAt: new Date('2026-12-20T13:05:00Z'),
};

function newSigner() {
  return TicketSigner.fromPem(undefined);
}

function splitToken(token: string) {
  const [version, payload, signature] = token.split('.') as [string, string, string];
  return { version, payload, signature };
}

function decodePayload(token: string): Record<string, unknown> {
  return JSON.parse(Buffer.from(splitToken(token).payload, 'base64url').toString()) as Record<
    string,
    unknown
  >;
}

/** Re-signs an arbitrary payload with a raw key, bypassing the signer's own checks. */
function forge(payload: unknown, privateKey: ReturnType<typeof generateKeyPairSync>['privateKey']) {
  const input = `v1.${Buffer.from(JSON.stringify(payload)).toString('base64url')}`;
  return `${input}.${cryptoSign(null, Buffer.from(input), privateKey).toString('base64url')}`;
}

describe('UUID packing', () => {
  it('round-trips and rejects junk', () => {
    expect(packUuid(CLAIMS.ticketId)).toHaveLength(22);
    expect(unpackUuid(packUuid(CLAIMS.ticketId))).toBe(CLAIMS.ticketId);
    expect(unpackUuid(packUuid(CLAIMS.ticketId.toUpperCase()))).toBe(CLAIMS.ticketId);
    expect(() => packUuid('nope')).toThrow();
    expect(unpackUuid('short')).toBeNull();
    expect(unpackUuid('!'.repeat(22))).toBeNull();
  });
});

describe('TicketSigner', () => {
  it('round-trips: sign then verify gives back the claims', () => {
    const signer = newSigner();
    const token = signer.sign(CLAIMS);
    expect(token).toMatch(/^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{86}$/);
    expect(signer.verify(token)).toEqual({ result: 'VALID', kid: signer.keyId, claims: CLAIMS });
    expect(signer.verify(token, { showId: CLAIMS.showId })).toMatchObject({ result: 'VALID' });
    expect(signer.verify(token, { showId: CLAIMS.showId.toUpperCase() }).result).toBe('VALID');
  });

  it('carries the documented payload fields and a key id', () => {
    const signer = newSigner();
    const payload = decodePayload(signer.sign(CLAIMS));
    expect(Object.keys(payload).sort()).toEqual(['bref', 'iat', 'kid', 'seat', 'sid', 'tid']);
    expect(payload).toMatchObject({
      kid: signer.keyId,
      seat: 'G9',
      bref: 'TB7K3M9Q',
      iat: 1797771900,
    });
    expect(signer.keyId).toMatch(/^[A-Za-z0-9_-]{8}$/);
  });

  it('reports WRONG_SHOW only for genuine tickets', () => {
    const signer = newSigner();
    const result = signer.verify(signer.sign(CLAIMS), {
      showId: '0193b2a4-0000-7000-8000-000000000000',
    });
    expect(result).toEqual({ result: 'WRONG_SHOW', kid: signer.keyId, claims: CLAIMS });
  });

  it('detects tampering with the payload or signature', () => {
    const signer = newSigner();
    const token = signer.sign(CLAIMS);
    const { payload, signature } = splitToken(token);

    const changedSeat = Buffer.from(
      JSON.stringify({ ...decodePayload(token), seat: 'A1' }),
    ).toString('base64url');
    expect(signer.verify(`v1.${changedSeat}.${signature}`).result).toBe('BAD_SIGNATURE');

    const flipped = Buffer.from(signature, 'base64url');
    flipped[0] = (flipped[0] ?? 0) ^ 0x01;
    expect(signer.verify(`v1.${payload}.${flipped.toString('base64url')}`).result).toBe(
      'BAD_SIGNATURE',
    );
    // A truncated signature is malformed-length but well-encoded: still a bad signature.
    expect(signer.verify(`v1.${payload}.${signature.slice(0, 40)}`).result).toBe('BAD_SIGNATURE');
  });

  it('rejects a token signed by a key with the same kid but different secret', () => {
    const signer = newSigner();
    const attacker = generateKeyPairSync('ed25519').privateKey;
    const forged = forge(
      {
        kid: signer.keyId,
        tid: packUuid(CLAIMS.ticketId),
        sid: packUuid(CLAIMS.showId),
        seat: 'A1',
        bref: 'TB7K3M9Q',
        iat: 1,
      },
      attacker,
    );
    expect(signer.verify(forged).result).toBe('BAD_SIGNATURE');
  });

  it('reports UNKNOWN_KEY for tickets from a key it does not know', () => {
    const other = newSigner();
    const signer = newSigner();
    expect(signer.verify(other.sign(CLAIMS))).toEqual({ result: 'UNKNOWN_KEY', kid: other.keyId });
  });

  it('supports rotation: retired public keys still verify, new tickets use the new key', () => {
    const oldKey = generateKeyPairSync('ed25519').privateKey;
    const oldSigner = new TicketSigner(oldKey);
    const oldTicket = oldSigner.sign(CLAIMS);

    const newKey = generateKeyPairSync('ed25519').privateKey;
    const rotated = TicketSigner.fromPem(
      newKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
      [createPublicKey(oldKey).export({ type: 'spki', format: 'pem' }).toString()],
    );
    expect(rotated.keyId).not.toBe(oldSigner.keyId);
    expect(rotated.verify(oldTicket)).toMatchObject({ result: 'VALID', kid: oldSigner.keyId });
    const newTicket = rotated.sign(CLAIMS);
    expect(decodePayload(newTicket).kid).toBe(rotated.keyId);
    expect(rotated.verify(newTicket)).toMatchObject({ result: 'VALID', kid: rotated.keyId });
    expect(
      rotated
        .publicKeys()
        .map((k) => k.kid)
        .sort(),
    ).toEqual([oldSigner.keyId, rotated.keyId].sort());
    // After the old key is dropped from the list, its tickets stop verifying.
    const dropped = new TicketSigner(newKey);
    expect(dropped.verify(oldTicket).result).toBe('UNKNOWN_KEY');
  });

  it('verifies offline with only the published public key', () => {
    const key = generateKeyPairSync('ed25519').privateKey;
    const signer = new TicketSigner(key);
    const token = signer.sign(CLAIMS);
    const [{ pem }] = signer.publicKeys() as [{ kid: string; pem: string }];
    // A scanner holding just the public key: wrap it in a verifier with a throwaway signing key.
    const scanner = new TicketSigner(generateKeyPairSync('ed25519').privateKey, [
      createPublicKey(pem),
    ]);
    expect(scanner.verify(token).result).toBe('VALID');
  });

  it.each([
    ['empty', ''],
    ['two parts', 'v1.abc'],
    ['four parts', 'v1.a.b.c'],
    ['wrong version', 'v2.eyJ9.AAAA'],
    ['not base64url', 'v1.@@@.AAAA'],
    ['non-canonical base64url', 'v1.eyJ9.AAAB'],
    ['payload not JSON', `v1.${Buffer.from('nope').toString('base64url')}.AAAA`],
    ['payload wrong shape', `v1.${Buffer.from('{"a":1}').toString('base64url')}.AAAA`],
    ['too long', `v1.${'A'.repeat(600)}.AAAA`],
  ])('reports MALFORMED for %s', (_name, token) => {
    expect(newSigner().verify(token)).toEqual({ result: 'MALFORMED' });
  });

  it('reports MALFORMED for extra payload fields and bad packed ids (even if signed)', () => {
    const key = generateKeyPairSync('ed25519').privateKey;
    const signer = new TicketSigner(key);
    const base = {
      kid: signer.keyId,
      tid: packUuid(CLAIMS.ticketId),
      sid: packUuid(CLAIMS.showId),
      seat: 'G9',
      bref: 'TB7K3M9Q',
      iat: 1,
    };
    expect(signer.verify(forge({ ...base, admin: true }, key)).result).toBe('MALFORMED');
    expect(signer.verify(forge({ ...base, tid: '!'.repeat(22) }, key)).result).toBe('MALFORMED');
    expect(signer.verify(forge(base, key)).result).toBe('VALID');
  });

  it('refuses non-Ed25519 keys and over-long labels', () => {
    const rsa = generateKeyPairSync('rsa', { modulusLength: 1024 }).privateKey;
    expect(() => new TicketSigner(rsa)).toThrow(/Ed25519/);
    expect(() =>
      TicketSigner.fromPem(rsa.export({ type: 'pkcs8', format: 'pem' }).toString()),
    ).toThrow(/Ed25519/);
    expect(() => newSigner().sign({ ...CLAIMS, seatLabel: 'X'.repeat(13) })).toThrow();
  });
});

describe('ticket QR', () => {
  it('keeps tokens small: QR version 12 (65×65 modules) at ECC M, even for worst-case labels', () => {
    // Measured: typical token 260 chars → version 12; worst case (11-char seat label,
    // 12-char booking reference) 277 chars → still version 12 (byte capacity 287 at M).
    // Packing the UUIDs as base64url saves 28 payload bytes (one QR version).
    const signer = newSigner();
    const typical = signer.sign(CLAIMS);
    const worst = signer.sign({
      ...CLAIMS,
      seatLabel: 'BALC-AA-128',
      bookingRef: 'TB7K3M9QXYZW',
      issuedAt: new Date('2099-12-31T23:59:59Z'),
    });
    expect(typical.length).toBeLessThanOrEqual(262);
    expect(worst.length).toBeLessThanOrEqual(287);
    expect(ticketQrInfo(typical)).toEqual({ version: 12, size: 65 });
    expect(ticketQrInfo(worst)).toEqual({ version: 12, size: 65 });
  });

  it('renders SVG and PNG', async () => {
    const token = newSigner().sign(CLAIMS);
    const svg = await ticketQrSvg(token);
    expect(svg).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
    expect(svg).toContain('width="256"');
    const png = await ticketQrPng(token);
    expect(png.subarray(0, 8)).toEqual(
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    );
  });
});
