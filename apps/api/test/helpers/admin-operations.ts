import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { paymentIntentResponseSchema } from '@theatre-buddy/contracts';
import type pg from 'pg';
import request from 'supertest';
import { adminApi, userWithRole } from './catalog-fixtures.js';
import { checkoutApi, settleWebhooks } from './checkout.js';
import { holdsApi, type OnSaleShow } from './reservations.js';

/** Authenticated HTTP client for any admin route (GET included). */
export function opsApi(app: INestApplication, token: string | null) {
  const call = (method: 'get' | 'post' | 'put' | 'patch' | 'delete', path: string) => {
    const r = request(app.getHttpServer())[method](`/api/v1/admin${path}`);
    return token ? r.set('Authorization', `Bearer ${token}`) : r;
  };
  return {
    get: (path: string) => call('get', path),
    post: (path: string, body?: object) => call('post', path).send(body),
    put: (path: string, body: object) => call('put', path).send(body),
  };
}

/** A STAFF user with `role` at `venueId`, signed in. */
export async function staffAt(
  app: INestApplication,
  databaseUrl: string,
  admin: ReturnType<typeof adminApi>,
  venueId: string,
  role: 'VENUE_MANAGER' | 'BOX_OFFICE' | 'SCANNER' = 'VENUE_MANAGER',
): Promise<string> {
  const email = `staff-${randomUUID()}@example.com`;
  const token = await userWithRole(app, databaseUrl, email, 'STAFF');
  const res = await admin.post(`/venues/${venueId}/staff`, { email, role });
  if (res.status !== 201)
    throw new Error(`grant staff → ${res.status}: ${JSON.stringify(res.body)}`);
  return token;
}

/** A customer reserves, checks out and pays (FAKE) for `labels`; returns the booking id. */
export async function bookAndPay(
  app: INestApplication,
  show: OnSaleShow,
  customerToken: string,
  labels: string[],
): Promise<string> {
  const hold = await holdsApi(app, customerToken)
    .create(
      show.showId,
      labels.map((l) => show.seat(l)),
    )
    .expect(201);
  const checkout = checkoutApi(app, customerToken);
  const quote = await checkout.quote(hold.body.holdId as string).expect(200);
  const booking = await checkout
    .create({
      holdId: hold.body.holdId as string,
      quotedTotalMinor: (quote.body as { total: { amountMinor: number } }).total.amountMinor,
    })
    .expect(201);
  const bookingId = (booking.body as { bookingId: string }).bookingId;
  const intent = paymentIntentResponseSchema.parse(
    (await checkout.pay(bookingId).expect(201)).body,
  );
  await checkout.fakeComplete(intent.paymentId).expect(200);
  await settleWebhooks(app);
  return bookingId;
}

/** Audit actions recorded for an entity, oldest first. */
export async function auditActions(
  sql: pg.Client,
  entityType: string,
  entityId: string,
): Promise<string[]> {
  const { rows } = await sql.query<{ action: string }>(
    `SELECT action FROM audit_logs WHERE entity_type = $1 AND entity_id = $2 ORDER BY id`,
    [entityType, entityId],
  );
  return rows.map((r) => r.action);
}

/** Polls until `check` passes (worker processes, background jobs). */
export async function until(check: () => Promise<boolean>, timeoutMs = 10_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!(await check())) {
    if (Date.now() > deadline) throw new Error('Timed out waiting');
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}
