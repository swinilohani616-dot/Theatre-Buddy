import {
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  type KeyObject,
} from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import type { UserRole } from '@theatre-buddy/contracts';
import { errors as joseErrors, jwtVerify, SignJWT } from 'jose';
import type { AppConfig } from '../config/config.schema.js';
import { APP_CONFIG } from '../config/config.module.js';
import { DomainError } from '../http/domain-error.js';

const ISSUER = 'theatre-buddy';
const AUDIENCE = 'theatre-buddy-api';
const ALGORITHM = 'EdDSA';

/** The authenticated caller, attached to the request by the AuthGuard. */
export interface AuthUser {
  id: string;
  role: UserRole;
  /** Refresh-session family the access token was issued from. */
  sessionId: string;
}

interface KeyPair {
  privateKey: KeyObject;
  publicKey: KeyObject;
  keyId: string;
}

function loadKeys(pem: string | undefined, logger: Logger): KeyPair {
  let privateKey: KeyObject;
  if (pem) {
    privateKey = createPrivateKey(pem);
    if (privateKey.asymmetricKeyType !== 'ed25519') {
      throw new Error('AUTH_JWT_PRIVATE_KEY must be an Ed25519 key');
    }
  } else {
    // Config validation guarantees this never happens in production.
    privateKey = generateKeyPairSync('ed25519').privateKey;
    logger.warn(
      'AUTH_JWT_PRIVATE_KEY is not set: using an ephemeral signing key. Access tokens become ' +
        'invalid on restart (users are signed back in silently via their refresh cookie).',
    );
  }
  const publicKey = createPublicKey(privateKey);
  const der = publicKey.export({ type: 'spki', format: 'der' });
  // `kid` lets verifiers pick the right key once keys are rotated.
  const keyId = createHash('sha256').update(der).digest('hex').slice(0, 16);
  return { privateKey, publicKey, keyId };
}

/** Signs and verifies short-lived access tokens (JWT, EdDSA). docs/08 §1. */
@Injectable()
export class TokenService {
  private readonly logger = new Logger('TokenService');
  private readonly keys: KeyPair;
  readonly accessTokenTtlSeconds: number;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.keys = loadKeys(config.auth.jwtPrivateKeyPem, this.logger);
    this.accessTokenTtlSeconds = config.auth.accessTokenTtlSeconds;
  }

  async signAccessToken(user: AuthUser): Promise<string> {
    return new SignJWT({ role: user.role, sid: user.sessionId })
      .setProtectedHeader({ alg: ALGORITHM, kid: this.keys.keyId, typ: 'at+jwt' })
      .setSubject(user.id)
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setIssuedAt()
      .setExpirationTime(`${this.accessTokenTtlSeconds}s`)
      .sign(this.keys.privateKey);
  }

  /** Throws TOKEN_EXPIRED for expired tokens and UNAUTHENTICATED for anything else invalid. */
  async verifyAccessToken(token: string): Promise<AuthUser> {
    try {
      const { payload } = await jwtVerify(token, this.keys.publicKey, {
        issuer: ISSUER,
        audience: AUDIENCE,
        algorithms: [ALGORITHM],
        typ: 'at+jwt',
      });
      const role = payload.role;
      const sid = payload.sid;
      if (
        typeof payload.sub !== 'string' ||
        typeof sid !== 'string' ||
        (role !== 'CUSTOMER' && role !== 'STAFF' && role !== 'PLATFORM_ADMIN')
      ) {
        throw new DomainError('UNAUTHENTICATED', { detail: 'The access token is malformed.' });
      }
      return { id: payload.sub, role, sessionId: sid };
    } catch (error) {
      if (error instanceof DomainError) throw error;
      if (error instanceof joseErrors.JWTExpired) {
        throw new DomainError('TOKEN_EXPIRED');
      }
      throw new DomainError('UNAUTHENTICATED', { detail: 'The access token is not valid.' });
    }
  }
}
