/**
 * Signed ticket QR tokens (docs/08 §5):
 *
 *   v1.<base64url(payload JSON)>.<base64url(Ed25519 signature)>
 *
 * The signature covers the ASCII bytes of `v1.<payload>` (version included, so a token cannot
 * be replayed under another format). The payload is
 * `{ kid, tid, sid, seat, bref, iat }`: key id, ticket id, show id, seat label, booking
 * reference and issue time (Unix seconds). UUIDs are packed as 22-character base64url
 * (16 bytes) to keep the QR small. `kid` lets door scanners and the API pick the right public
 * key after a rotation: verification works offline with the public keys alone.
 */
import {
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  sign as cryptoSign,
  verify as cryptoVerify,
  type KeyObject,
} from 'node:crypto';
import { MAX_TICKET_TOKEN_LENGTH } from '@theatre-buddy/contracts';
import { z } from 'zod';

export const TICKET_TOKEN_VERSION = 'v1';

export interface TicketClaims {
  ticketId: string;
  showId: string;
  seatLabel: string;
  bookingRef: string;
  issuedAt: Date;
}

export type TicketVerification =
  | { result: 'VALID'; kid: string; claims: TicketClaims }
  /** Signature is valid, but the ticket is for another show. */
  | { result: 'WRONG_SHOW'; kid: string; claims: TicketClaims }
  | { result: 'BAD_SIGNATURE' }
  | { result: 'UNKNOWN_KEY'; kid: string }
  | { result: 'MALFORMED' };

export type TicketVerificationResult = TicketVerification['result'];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const B64URL = /^[A-Za-z0-9_-]+$/;

/** 36-char UUID → 22-char base64url of its 16 bytes. */
export function packUuid(uuid: string): string {
  if (!UUID.test(uuid)) throw new Error(`Not a UUID: ${uuid}`);
  return Buffer.from(uuid.replaceAll('-', ''), 'hex').toString('base64url');
}

export function unpackUuid(packed: string): string | null {
  if (packed.length !== 22 || !B64URL.test(packed)) return null;
  const hex = Buffer.from(packed, 'base64url').toString('hex');
  if (hex.length !== 32) return null;
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Rejects non-canonical encodings, so each ticket has exactly one valid token string. */
function isCanonicalBase64url(value: string): boolean {
  return B64URL.test(value) && Buffer.from(value, 'base64url').toString('base64url') === value;
}

const payloadSchema = z
  .object({
    kid: z.string().regex(/^[A-Za-z0-9_-]{1,16}$/),
    tid: z.string().length(22),
    sid: z.string().length(22),
    seat: z.string().min(1).max(12),
    bref: z.string().min(1).max(12),
    iat: z.number().int().nonnegative(),
  })
  .strict();

/** 8 base64url characters (48 bits) of the SHA-256 of the SPKI public key. */
export function ticketKeyId(publicKey: KeyObject): string {
  const der = publicKey.export({ type: 'spki', format: 'der' });
  return createHash('sha256').update(der).digest('base64url').slice(0, 8);
}

function ed25519PrivateKey(pem: string): KeyObject {
  const key = createPrivateKey(pem);
  if (key.asymmetricKeyType !== 'ed25519') {
    throw new Error('TICKET_SIGNING_PRIVATE_KEY must be an Ed25519 key');
  }
  return key;
}

function ed25519PublicKey(pem: string): KeyObject {
  const key = createPublicKey(pem);
  if (key.asymmetricKeyType !== 'ed25519') {
    throw new Error('TICKET_VERIFY_PUBLIC_KEYS must contain Ed25519 public keys');
  }
  return key;
}

export class TicketSigner {
  /** Key id of the current signing key; store it as `tickets.signing_key_id`. */
  readonly keyId: string;
  private readonly privateKey: KeyObject;
  private readonly verifyKeys: ReadonlyMap<string, KeyObject>;

  /**
   * @param privateKey current Ed25519 signing key
   * @param retiredPublicKeys previous keys whose tickets must still verify (rotation)
   */
  constructor(privateKey: KeyObject, retiredPublicKeys: readonly KeyObject[] = []) {
    if (privateKey.asymmetricKeyType !== 'ed25519') {
      throw new Error('Ticket signing key must be Ed25519');
    }
    this.privateKey = privateKey;
    const current = createPublicKey(privateKey);
    this.keyId = ticketKeyId(current);
    const keys = new Map<string, KeyObject>();
    for (const key of retiredPublicKeys) {
      if (key.asymmetricKeyType !== 'ed25519') throw new Error('Ticket keys must be Ed25519');
      keys.set(ticketKeyId(key), key);
    }
    keys.set(this.keyId, current);
    this.verifyKeys = keys;
  }

  /** From PEM configuration; without a private key, an ephemeral one (development only). */
  static fromPem(privateKeyPem: string | undefined, retiredPublicKeyPems: readonly string[] = []) {
    const privateKey = privateKeyPem
      ? ed25519PrivateKey(privateKeyPem)
      : generateKeyPairSync('ed25519').privateKey;
    return new TicketSigner(privateKey, retiredPublicKeyPems.map(ed25519PublicKey));
  }

  /** Public keys that verify tickets (for offline door scanners). */
  publicKeys(): Array<{ kid: string; pem: string }> {
    return [...this.verifyKeys].map(([kid, key]) => ({
      kid,
      pem: key.export({ type: 'spki', format: 'pem' }).toString(),
    }));
  }

  sign(claims: TicketClaims): string {
    if (claims.seatLabel.length === 0 || claims.seatLabel.length > 12) {
      throw new Error('Seat label must be 1–12 characters');
    }
    if (claims.bookingRef.length === 0 || claims.bookingRef.length > 12) {
      throw new Error('Booking reference must be 1–12 characters');
    }
    const payload = {
      kid: this.keyId,
      tid: packUuid(claims.ticketId),
      sid: packUuid(claims.showId),
      seat: claims.seatLabel,
      bref: claims.bookingRef,
      iat: Math.floor(claims.issuedAt.getTime() / 1000),
    };
    const signingInput = `${TICKET_TOKEN_VERSION}.${Buffer.from(JSON.stringify(payload)).toString('base64url')}`;
    const signature = cryptoSign(null, Buffer.from(signingInput), this.privateKey);
    return `${signingInput}.${signature.toString('base64url')}`;
  }

  /**
   * Checks format, key, signature and (when given) the show, in that order. Never throws.
   * MALFORMED and UNKNOWN_KEY are reported as BAD_SIGNATURE to the scanner (docs/04 §10).
   */
  verify(token: string, options: { showId?: string } = {}): TicketVerification {
    if (typeof token !== 'string' || token.length > MAX_TICKET_TOKEN_LENGTH) {
      return { result: 'MALFORMED' };
    }
    const parts = token.trim().split('.');
    if (parts.length !== 3) return { result: 'MALFORMED' };
    const [version, encodedPayload, encodedSignature] = parts as [string, string, string];
    if (
      version !== TICKET_TOKEN_VERSION ||
      !isCanonicalBase64url(encodedPayload) ||
      !isCanonicalBase64url(encodedSignature)
    ) {
      return { result: 'MALFORMED' };
    }

    let payload: z.infer<typeof payloadSchema>;
    try {
      const parsed = payloadSchema.safeParse(
        JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8')),
      );
      if (!parsed.success) return { result: 'MALFORMED' };
      payload = parsed.data;
    } catch {
      return { result: 'MALFORMED' };
    }
    const ticketId = unpackUuid(payload.tid);
    const showId = unpackUuid(payload.sid);
    if (!ticketId || !showId) return { result: 'MALFORMED' };

    const key = this.verifyKeys.get(payload.kid);
    if (!key) return { result: 'UNKNOWN_KEY', kid: payload.kid };

    const signature = Buffer.from(encodedSignature, 'base64url');
    if (signature.length !== 64) return { result: 'BAD_SIGNATURE' };
    const valid = cryptoVerify(null, Buffer.from(`${version}.${encodedPayload}`), key, signature);
    if (!valid) return { result: 'BAD_SIGNATURE' };

    const claims: TicketClaims = {
      ticketId,
      showId,
      seatLabel: payload.seat,
      bookingRef: payload.bref,
      issuedAt: new Date(payload.iat * 1000),
    };
    if (options.showId && options.showId.toLowerCase() !== showId) {
      return { result: 'WRONG_SHOW', kid: payload.kid, claims };
    }
    return { result: 'VALID', kid: payload.kid, claims };
  }
}
