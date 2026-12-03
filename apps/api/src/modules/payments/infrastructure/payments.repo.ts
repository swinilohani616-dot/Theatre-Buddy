import type { PaymentProviderName, PaymentStatus } from '@theatre-buddy/contracts';
import type { TxClient } from '../../reservations/index.js';
import type { Queryable } from '../../bookings/infrastructure/bookings.repo.js';
import type { RefundReason } from '../providers/payment-provider.interface.js';

/** SQL for payments and refunds (docs/03 §7). Never stores card details: ids, amounts, statuses. */

export interface PaymentRow {
  id: string;
  bookingId: string;
  provider: PaymentProviderName;
  providerPaymentId: string | null;
  amountMinor: number;
  currency: string;
  status: PaymentStatus;
  idempotencyKey: string;
  statusAt: Date | null;
  failureMessage: string | null;
}

const PAYMENT_COLUMNS = `id, booking_id, provider::text AS provider, provider_payment_id, amount_minor,
  currency, status::text AS status, idempotency_key, status_at, failure_message`;

interface RawPayment {
  id: string;
  booking_id: string;
  provider: PaymentProviderName;
  provider_payment_id: string | null;
  amount_minor: string;
  currency: string;
  status: PaymentStatus;
  idempotency_key: string;
  status_at: Date | null;
  failure_message: string | null;
}

const toPayment = (r: RawPayment): PaymentRow => ({
  id: r.id,
  bookingId: r.booking_id,
  provider: r.provider,
  providerPaymentId: r.provider_payment_id,
  amountMinor: Number(r.amount_minor),
  currency: r.currency,
  status: r.status,
  idempotencyKey: r.idempotency_key,
  statusAt: r.status_at,
  failureMessage: r.failure_message,
});

/**
 * Locks the payment an event refers to: by our id when the provider echoes it (metadata),
 * otherwise by the provider's id. Step 1 of the confirmation lock order (docs/07 §7.3):
 * concurrent events for one payment queue here.
 */
export async function lockPaymentFor(
  client: TxClient,
  ref: {
    paymentId?: string | null;
    provider: PaymentProviderName;
    providerPaymentId?: string | null;
  },
): Promise<PaymentRow | undefined> {
  if (ref.paymentId && /^[0-9a-f-]{36}$/i.test(ref.paymentId)) {
    const { rows } = await client.query<RawPayment>(
      `SELECT ${PAYMENT_COLUMNS} FROM payments WHERE id = $1 AND provider = $2 FOR UPDATE`,
      [ref.paymentId, ref.provider],
    );
    if (rows[0]) return toPayment(rows[0]);
  }
  if (!ref.providerPaymentId) return undefined;
  const { rows } = await client.query<RawPayment>(
    `SELECT ${PAYMENT_COLUMNS} FROM payments
     WHERE provider = $1 AND provider_payment_id = $2 FOR UPDATE`,
    [ref.provider, ref.providerPaymentId],
  );
  return rows[0] && toPayment(rows[0]);
}

export async function lockPayment(client: TxClient, id: string): Promise<PaymentRow | undefined> {
  const { rows } = await client.query<RawPayment>(
    `SELECT ${PAYMENT_COLUMNS} FROM payments WHERE id = $1 FOR UPDATE`,
    [id],
  );
  return rows[0] && toPayment(rows[0]);
}

export async function findPayment(db: Queryable, id: string): Promise<PaymentRow | undefined> {
  const { rows } = await db.query<RawPayment>(
    `SELECT ${PAYMENT_COLUMNS} FROM payments WHERE id = $1`,
    [id],
  );
  return rows[0] && toPayment(rows[0]);
}

export async function findPaymentByKey(
  db: Queryable,
  idempotencyKey: string,
): Promise<PaymentRow | undefined> {
  const { rows } = await db.query<RawPayment>(
    `SELECT ${PAYMENT_COLUMNS} FROM payments WHERE idempotency_key = $1`,
    [idempotencyKey],
  );
  return rows[0] && toPayment(rows[0]);
}

export async function latestPayment(
  db: Queryable,
  bookingId: string,
): Promise<PaymentRow | undefined> {
  const { rows } = await db.query<RawPayment>(
    `SELECT ${PAYMENT_COLUMNS} FROM payments WHERE booking_id = $1
     ORDER BY created_at DESC, id DESC LIMIT 1`,
    [bookingId],
  );
  return rows[0] && toPayment(rows[0]);
}

export async function paymentsOfBooking(db: Queryable, bookingId: string): Promise<PaymentRow[]> {
  const { rows } = await db.query<RawPayment>(
    `SELECT ${PAYMENT_COLUMNS} FROM payments WHERE booking_id = $1 ORDER BY created_at, id`,
    [bookingId],
  );
  return rows.map(toPayment);
}

export async function insertPayment(
  client: TxClient,
  input: {
    bookingId: string;
    provider: PaymentProviderName;
    amountMinor: number;
    currency: string;
    idempotencyKey: string;
  },
): Promise<PaymentRow> {
  const { rows } = await client.query<RawPayment>(
    `INSERT INTO payments (booking_id, provider, amount_minor, currency, idempotency_key)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING ${PAYMENT_COLUMNS}`,
    [input.bookingId, input.provider, input.amountMinor, input.currency, input.idempotencyKey],
  );
  return toPayment(rows[0]!);
}

/** Records a status the caller decided to apply (see `shouldApplyPaymentStatus`). */
export async function updatePaymentStatus(
  client: TxClient,
  paymentId: string,
  update: {
    status: PaymentStatus;
    at: Date | null;
    failure: { code: string; message: string } | null;
    providerPaymentId?: string | null;
  },
): Promise<void> {
  await client.query(
    `UPDATE payments
     SET status = $2::payment_status,
         status_at = coalesce($3, status_at),
         failure_code = CASE WHEN $2::text = 'FAILED' THEN $4 ELSE NULL END,
         failure_message = CASE WHEN $2::text = 'FAILED' THEN $5 ELSE NULL END,
         succeeded_at = CASE WHEN $2::text = 'SUCCEEDED' AND succeeded_at IS NULL THEN now()
                             ELSE succeeded_at END,
         provider_payment_id = coalesce(provider_payment_id, $6)
     WHERE id = $1`,
    [
      paymentId,
      update.status,
      update.at,
      update.failure?.code ?? null,
      update.failure?.message ?? null,
      update.providerPaymentId ?? null,
    ],
  );
}

export async function setProviderPaymentId(
  client: Queryable,
  paymentId: string,
  providerPaymentId: string,
): Promise<void> {
  await client.query(
    `UPDATE payments SET provider_payment_id = $2 WHERE id = $1 AND provider_payment_id IS NULL`,
    [paymentId, providerPaymentId],
  );
}

export interface RefundRow {
  id: string;
  paymentId: string;
  bookingId: string;
  amountMinor: number;
  currency: string;
  reason: RefundReason;
  status: 'PENDING' | 'SUBMITTED' | 'SUCCEEDED' | 'FAILED';
  idempotencyKey: string;
  providerRefundId: string | null;
  attempts: number;
}

const REFUND_COLUMNS = `id, payment_id, booking_id, amount_minor, currency, reason::text AS reason,
  status::text AS status, idempotency_key, provider_refund_id, attempts`;

interface RawRefund {
  id: string;
  payment_id: string;
  booking_id: string;
  amount_minor: string;
  currency: string;
  reason: RefundReason;
  status: RefundRow['status'];
  idempotency_key: string;
  provider_refund_id: string | null;
  attempts: number;
}

const toRefund = (r: RawRefund): RefundRow => ({
  id: r.id,
  paymentId: r.payment_id,
  bookingId: r.booking_id,
  amountMinor: Number(r.amount_minor),
  currency: r.currency,
  reason: r.reason,
  status: r.status,
  idempotencyKey: r.idempotency_key,
  providerRefundId: r.provider_refund_id,
  attempts: r.attempts,
});

/**
 * Records a full refund of a payment. One automatic refund per payment: the idempotency key
 * `refund-<paymentId>` is UNIQUE, so replays create nothing new. Returns the refund id, or
 * undefined when it already existed.
 */
export async function insertRefund(
  client: TxClient,
  payment: PaymentRow,
  reason: RefundReason,
  bookingId: string = payment.bookingId,
): Promise<string | undefined> {
  const { rows } = await client.query<{ id: string }>(
    `INSERT INTO refunds (payment_id, booking_id, amount_minor, currency, reason, idempotency_key)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (idempotency_key) DO NOTHING
     RETURNING id`,
    [payment.id, bookingId, payment.amountMinor, payment.currency, reason, `refund-${payment.id}`],
  );
  return rows[0]?.id;
}

export async function findRefund(db: Queryable, id: string): Promise<RefundRow | undefined> {
  const { rows } = await db.query<RawRefund>(
    `SELECT ${REFUND_COLUMNS} FROM refunds WHERE id = $1`,
    [id],
  );
  return rows[0] && toRefund(rows[0]);
}

export async function lockRefund(client: TxClient, id: string): Promise<RefundRow | undefined> {
  const { rows } = await client.query<RawRefund>(
    `SELECT ${REFUND_COLUMNS} FROM refunds WHERE id = $1 FOR UPDATE`,
    [id],
  );
  return rows[0] && toRefund(rows[0]);
}

/** A refund by the provider's id, or (before we stored it) by the payment and amount. */
export async function findRefundForEvent(
  db: Queryable,
  ref: {
    provider: PaymentProviderName;
    providerRefundId: string | null;
    providerPaymentId: string | null;
    amountMinor: number | null;
  },
): Promise<RefundRow | undefined> {
  if (ref.providerRefundId) {
    const { rows } = await db.query<RawRefund>(
      `SELECT ${REFUND_COLUMNS} FROM refunds WHERE provider_refund_id = $1`,
      [ref.providerRefundId],
    );
    if (rows[0]) return toRefund(rows[0]);
  }
  if (!ref.providerPaymentId) return undefined;
  const { rows } = await db.query<RawRefund>(
    `SELECT r.id, r.payment_id, r.booking_id, r.amount_minor, r.currency,
            r.reason::text AS reason, r.status::text AS status, r.idempotency_key,
            r.provider_refund_id, r.attempts
     FROM refunds r JOIN payments p ON p.id = r.payment_id
     WHERE p.provider = $1 AND p.provider_payment_id = $2 AND r.provider_refund_id IS NULL
       AND ($3::bigint IS NULL OR r.amount_minor = $3)
     ORDER BY r.created_at LIMIT 1`,
    [ref.provider, ref.providerPaymentId, ref.amountMinor],
  );
  return rows[0] && toRefund(rows[0]);
}
