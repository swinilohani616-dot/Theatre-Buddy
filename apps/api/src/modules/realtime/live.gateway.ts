import { Inject, Logger } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
  type OnGatewayConnection,
} from '@nestjs/websockets';
import {
  LIVE_CLIENT_EVENTS,
  LIVE_NAMESPACE,
  LIVE_SERVER_EVENTS,
  holdSubscribeSchema,
  pingSchema,
  showSubscribeSchema,
  showUnsubscribeSchema,
  type Ack,
  type ShowSubscribeAck,
} from '@theatre-buddy/contracts';
import type pg from 'pg';
import type { Namespace, Socket } from 'socket.io';
import { AccountStatusService } from '../../platform/auth/account-status.service.js';
import { TokenService, type AuthUser } from '../../platform/auth/token.service.js';
import { DB_POOL } from '../../platform/database/database.module.js';
import type { LiveMessage } from './live-message.js';

interface SocketData {
  /**
   * The handshake token's user, verified asynchronously. Stored as a promise, assigned
   * synchronously on connection, so a message sent right after connecting waits for it.
   */
  user?: Promise<AuthUser | undefined>;
}
type LiveSocket = Socket<
  Record<string, never>,
  Record<string, never>,
  Record<string, never>,
  SocketData
>;

export const showRoom = (showId: string) => `show:${showId}`;
export const holdRoom = (holdId: string) => `hold:${holdId}`;

/**
 * Socket.IO gateway, namespace `/live` (docs/02 §5, docs/04 §12). Clients join `show:{id}`
 * rooms for public seat deltas and, when signed in, `hold:{id}` rooms for their own hold's
 * countdown events. Holds are never created over the socket; mutations go through REST.
 *
 * Events reach this instance through PostgreSQL `LISTEN live_events` (LiveEventsListener),
 * so every API instance fans out to its own sockets without shared infrastructure.
 */
@WebSocketGateway({ namespace: LIVE_NAMESPACE })
export class LiveGateway implements OnGatewayConnection {
  private readonly logger = new Logger('LiveGateway');

  @WebSocketServer()
  server!: Namespace;

  constructor(
    private readonly tokens: TokenService,
    private readonly accounts: AccountStatusService,
    @Inject(DB_POOL) private readonly pool: pg.Pool,
  ) {}

  /** The handshake token is optional: anonymous visitors may follow public show rooms. */
  handleConnection(socket: LiveSocket): void {
    const token = (socket.handshake.auth as { token?: unknown } | undefined)?.token;
    socket.data.user = this.verify(token);
  }

  @SubscribeMessage(LIVE_CLIENT_EVENTS.showSubscribe)
  async subscribeShow(
    @ConnectedSocket() socket: LiveSocket,
    @MessageBody() body: unknown,
  ): Promise<ShowSubscribeAck> {
    const parsed = showSubscribeSchema.safeParse(body);
    if (!parsed.success) return { ok: false, error: 'VALIDATION_FAILED' };
    const { showId, knownVersion } = parsed.data;
    // Join first, then read the version: a delta committed in between is delivered and,
    // having version ≤ currentVersion, ignored by the client. Nothing is lost.
    await socket.join(showRoom(showId));
    const version = await this.showVersion(showId);
    if (version === undefined) {
      await socket.leave(showRoom(showId));
      return { ok: false, error: 'NOT_FOUND' };
    }
    return {
      ok: true,
      currentVersion: version,
      resync: knownVersion !== undefined && knownVersion !== version,
    };
  }

  @SubscribeMessage(LIVE_CLIENT_EVENTS.showUnsubscribe)
  async unsubscribeShow(
    @ConnectedSocket() socket: LiveSocket,
    @MessageBody() body: unknown,
  ): Promise<Ack> {
    const parsed = showUnsubscribeSchema.safeParse(body);
    if (!parsed.success) return { ok: false, error: 'VALIDATION_FAILED' };
    await socket.leave(showRoom(parsed.data.showId));
    return { ok: true };
  }

  /** Private hold room: only the hold's owner may join (checked against the database). */
  @SubscribeMessage(LIVE_CLIENT_EVENTS.holdSubscribe)
  async subscribeHold(
    @ConnectedSocket() socket: LiveSocket,
    @MessageBody() body: unknown,
  ): Promise<Ack> {
    const parsed = holdSubscribeSchema.safeParse(body);
    if (!parsed.success) return { ok: false, error: 'VALIDATION_FAILED' };
    // A fresh token in the payload wins (access tokens last 15 minutes; sockets live longer).
    const fresh = await this.verify(parsed.data.token);
    if (fresh) socket.data.user = Promise.resolve(fresh);
    const user = fresh ?? (await socket.data.user);
    if (!user) return { ok: false, error: 'UNAUTHENTICATED' };
    const { rows } = await this.pool.query<{ user_id: string | null }>(
      `SELECT user_id FROM seat_holds WHERE id = $1`,
      [parsed.data.holdId],
    );
    if (rows[0]?.user_id !== user.id) return { ok: false, error: 'NOT_FOUND' };
    await socket.join(holdRoom(parsed.data.holdId));
    return { ok: true };
  }

  /** Clock-offset estimation for countdowns. */
  @SubscribeMessage(LIVE_CLIENT_EVENTS.ping)
  ping(@MessageBody() body: unknown): { t: number; serverTime: string } | Ack {
    const parsed = pingSchema.safeParse(body);
    if (!parsed.success) return { ok: false, error: 'VALIDATION_FAILED' };
    return { t: parsed.data.t, serverTime: new Date().toISOString() };
  }

  /** Delivers one message from `LISTEN live_events` to the right room on this instance. */
  dispatch(message: LiveMessage): void {
    switch (message.type) {
      case 'seats.changed':
        if (message.truncated) {
          this.server.to(showRoom(message.showId)).emit(LIVE_SERVER_EVENTS.showResyncRequired, {
            showId: message.showId,
            version: message.version,
          });
        } else {
          this.server.to(showRoom(message.showId)).emit(LIVE_SERVER_EVENTS.seatStatusChanged, {
            showId: message.showId,
            version: message.version,
            changes: message.changes,
          });
        }
        return;
      case 'show.resync':
        this.server.to(showRoom(message.showId)).emit(LIVE_SERVER_EVENTS.showResyncRequired, {
          showId: message.showId,
          version: message.version,
        });
        return;
      case 'hold.expiring':
        this.server.to(holdRoom(message.holdId)).emit(LIVE_SERVER_EVENTS.holdExpiring, {
          holdId: message.holdId,
          expiresAt: message.expiresAt,
          secondsLeft: message.secondsLeft,
        });
        return;
      case 'hold.expired':
        this.server.to(holdRoom(message.holdId)).emit(LIVE_SERVER_EVENTS.holdExpired, {
          holdId: message.holdId,
          releasedSeatIds: message.releasedSeatIds ?? [],
        });
        return;
    }
  }

  /**
   * After the LISTEN connection was lost, events may have been missed: tell every show room
   * on this instance to resync (clients refetch the seat map).
   */
  async resyncAllShows(): Promise<void> {
    const showIds = [...this.server.adapter.rooms.keys()]
      .filter((room) => room.startsWith('show:'))
      .map((room) => room.slice('show:'.length));
    for (const showId of showIds) {
      const version = await this.showVersion(showId).catch(() => undefined);
      if (version === undefined) continue;
      this.dispatch({ type: 'show.resync', showId, version });
    }
    if (showIds.length) this.logger.log(`Asked ${showIds.length} show rooms to resync`);
  }

  private async verify(token: unknown): Promise<AuthUser | undefined> {
    if (typeof token !== 'string' || !token) return undefined;
    // Like the HTTP AuthGuard: a valid signature is not enough, the account must still be
    // active (Phase 8C suspension). A refused token makes the socket anonymous, so it can
    // still follow public show rooms but never join a private hold room.
    return this.tokens
      .verifyAccessToken(token)
      .then((user) => this.accounts.resolve(user))
      .catch(() => undefined);
  }

  private async showVersion(showId: string): Promise<number | undefined> {
    const { rows } = await this.pool.query<{ v: string }>(
      `SELECT availability_version AS v FROM shows WHERE id = $1 AND status <> 'SCHEDULED'`,
      [showId],
    );
    return rows[0] ? Number(rows[0].v) : undefined;
  }
}
