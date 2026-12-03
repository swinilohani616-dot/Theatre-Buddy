import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import type { LoginRequest, RegisterRequest } from '@theatre-buddy/contracts';
import type { AppConfig } from '../../platform/config/config.schema.js';
import { APP_CONFIG } from '../../platform/config/config.module.js';
import { DB } from '../../platform/database/database.module.js';
import type { Database } from '../../platform/database/database.js';
import { TokenService } from '../../platform/auth/token.service.js';
import { DomainError } from '../../platform/http/domain-error.js';
import { PasswordService } from './password.service.js';
import {
  type ClientMeta,
  hashToken,
  newRefreshToken,
  SessionsRepository,
} from './sessions.repository.js';
import { UsersRepository, type UserRow } from './users.repository.js';

/**
 * A rotated refresh token presented again within this window is treated as a benign race
 * (two tabs refreshing at once with the same cookie), not as theft. Outside the window,
 * reuse revokes the whole session family (docs/08 §1).
 */
export const ROTATION_GRACE_MS = 20_000;

export interface AuthResult {
  user: UserRow;
  accessToken: string;
  refreshToken: string;
  refreshExpiresAt: Date;
}

type RefreshOutcome = { kind: 'ok'; result: AuthResult } | { kind: 'error'; error: DomainError };

@Injectable()
export class AuthService {
  private readonly logger = new Logger('Auth');

  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly users: UsersRepository,
    private readonly sessions: SessionsRepository,
    private readonly passwords: PasswordService,
    private readonly tokens: TokenService,
  ) {}

  async register(input: RegisterRequest, meta: ClientMeta): Promise<AuthResult> {
    const passwordHash = await this.passwords.hash(input.password);
    const user = await this.users.create({
      email: input.email,
      passwordHash,
      fullName: input.fullName,
      phone: input.phone,
    });
    this.logger.log({ userId: user.id }, 'User registered');
    return this.startSession(user, meta);
  }

  async login(input: LoginRequest, meta: ClientMeta): Promise<AuthResult> {
    const user = await this.users.findByEmail(input.email);
    if (!user) {
      await this.passwords.verify(null, input.password); // equalise timing
      throw new DomainError('INVALID_CREDENTIALS');
    }

    // Checked before the password so a locked account does not reveal whether a guess was right.
    if (user.lockedUntil && user.lockedUntil > new Date()) {
      throw this.lockedError(user.lockedUntil);
    }

    const valid = await this.passwords.verify(user.passwordHash, input.password);
    if (!valid) {
      const lockedUntil = await this.users.recordFailedLogin(user.id);
      this.logger.warn({ userId: user.id, locked: lockedUntil !== null }, 'Failed login');
      throw lockedUntil ? this.lockedError(lockedUntil) : new DomainError('INVALID_CREDENTIALS');
    }

    // Only revealed to someone who knows the password.
    if (user.status !== 'ACTIVE') throw new DomainError('ACCOUNT_SUSPENDED');

    await this.users.recordSuccessfulLogin(user.id);
    return this.startSession(user, meta);
  }

  /**
   * Exchanges a refresh token for a new access token and a new refresh token.
   * The session row is locked for the duration, so concurrent refreshes serialise.
   */
  async refresh(refreshToken: string, meta: ClientMeta): Promise<AuthResult> {
    const outcome = await this.db.transaction(async (tx): Promise<RefreshOutcome> => {
      const session = await this.sessions.findByHashForUpdate(hashToken(refreshToken), tx);
      if (!session) return { kind: 'error', error: new DomainError('REFRESH_INVALID') };
      if (session.revokedAt) return { kind: 'error', error: new DomainError('SESSION_REVOKED') };
      if (session.expiresAt <= new Date()) {
        return { kind: 'error', error: new DomainError('REFRESH_INVALID') };
      }

      if (session.rotatedAt) {
        const age = Date.now() - session.rotatedAt.getTime();
        if (age > ROTATION_GRACE_MS) {
          // An old token was replayed: assume it was stolen and end every session in the family.
          await this.sessions.revokeFamily(session.familyId, 'REUSE_DETECTED', tx);
          this.logger.warn(
            { userId: session.userId, familyId: session.familyId },
            'Refresh token reuse',
          );
          return { kind: 'error', error: new DomainError('SESSION_REVOKED') };
        }
      }

      const user = await this.users.findById(session.userId, tx);
      if (!user || user.status !== 'ACTIVE') {
        await this.sessions.revokeFamily(session.familyId, 'ACCOUNT_INACTIVE', tx);
        return { kind: 'error', error: new DomainError('SESSION_REVOKED') };
      }

      const issued = await this.issueTokens(user, session.familyId, meta, tx);
      await this.sessions.markRotated(session.id, issued.sessionId, tx);
      return { kind: 'ok', result: issued.result };
    });

    // Errors are returned from the transaction (not thrown) so revocations still commit.
    if (outcome.kind === 'error') throw outcome.error;
    return outcome.result;
  }

  /** Ends the session family of the given refresh token. Idempotent. */
  async logout(refreshToken: string | undefined): Promise<void> {
    if (!refreshToken) return;
    const session = await this.sessions.findByHash(hashToken(refreshToken));
    if (session) await this.sessions.revokeFamily(session.familyId, 'LOGOUT');
  }

  private async startSession(user: UserRow, meta: ClientMeta): Promise<AuthResult> {
    const { result } = await this.issueTokens(user, randomUUID(), meta, this.db);
    return result;
  }

  private async issueTokens(
    user: UserRow,
    familyId: string,
    meta: ClientMeta,
    db: Parameters<SessionsRepository['create']>[1],
  ): Promise<{ result: AuthResult; sessionId: string }> {
    const refreshToken = newRefreshToken();
    const refreshExpiresAt = new Date(
      Date.now() + this.config.auth.refreshTokenTtlDays * 24 * 60 * 60 * 1000,
    );
    const session = await this.sessions.create(
      {
        userId: user.id,
        familyId,
        tokenHash: hashToken(refreshToken),
        expiresAt: refreshExpiresAt,
        meta,
      },
      db,
    );
    const accessToken = await this.tokens.signAccessToken({
      id: user.id,
      role: user.role,
      sessionId: familyId,
    });
    return { result: { user, accessToken, refreshToken, refreshExpiresAt }, sessionId: session.id };
  }

  private lockedError(lockedUntil: Date): DomainError {
    const retryAfterSeconds = Math.max(1, Math.ceil((lockedUntil.getTime() - Date.now()) / 1000));
    return new DomainError('ACCOUNT_LOCKED', {
      detail: `Too many failed sign-in attempts. Try again in ${Math.ceil(retryAfterSeconds / 60)} minutes.`,
      meta: { retryAfterSeconds },
    });
  }
}
