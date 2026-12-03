import { sql } from 'drizzle-orm';
import {
  bigint,
  char,
  index,
  inet,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { users } from './identity.js';

/**
 * Transactional outbox (docs/07 §9): written in the same transaction as the state
 * change it describes, then relayed by the worker. An insert trigger issues
 * `pg_notify('outbox', '')` so the relay wakes immediately.
 */
export const outboxEvents = pgTable(
  'outbox_events',
  {
    id: bigint({ mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    aggregateType: varchar({ length: 40 }).notNull(),
    aggregateId: uuid().notNull(),
    eventType: varchar({ length: 80 }).notNull(),
    payload: jsonb().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    publishedAt: timestamp({ withTimezone: true }),
    attempts: integer().notNull().default(0),
  },
  (t) => [
    index('outbox_events_unpublished_idx')
      .on(t.id)
      .where(sql`${t.publishedAt} IS NULL`),
  ],
);

export const auditActorType = pgEnum('audit_actor_type', ['USER', 'SYSTEM', 'WEBHOOK']);

/** Every admin mutation and booking state change is recorded here (docs/03 §8). */
export const auditLogs = pgTable(
  'audit_logs',
  {
    id: bigint({ mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    actorUserId: uuid().references(() => users.id, { onDelete: 'set null' }),
    actorType: auditActorType().notNull(),
    action: varchar({ length: 80 }).notNull(),
    entityType: varchar({ length: 40 }).notNull(),
    entityId: varchar({ length: 64 }).notNull(),
    before: jsonb(),
    after: jsonb(),
    requestId: varchar({ length: 64 }),
    ip: inet(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('audit_logs_entity_idx').on(t.entityType, t.entityId),
    index('audit_logs_actor_idx').on(t.actorUserId, t.createdAt),
  ],
);

export const idempotencyStatus = pgEnum('idempotency_status', ['IN_PROGRESS', 'COMPLETED']);

/**
 * Stored results of mutating requests that carried an `Idempotency-Key`, so a
 * retried request returns the original response instead of acting twice (docs/07 §5).
 */
export const idempotencyKeys = pgTable(
  'idempotency_keys',
  {
    ownerKey: text().notNull(),
    key: varchar({ length: 64 }).notNull(),
    requestHash: char({ length: 64 }).notNull(),
    status: idempotencyStatus().notNull().default('IN_PROGRESS'),
    responseStatus: integer(),
    responseBody: jsonb(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.ownerKey, t.key] }),
    index('idempotency_keys_expires_idx').on(t.expiresAt),
  ],
);
