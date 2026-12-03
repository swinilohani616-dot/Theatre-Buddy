import type pg from 'pg';
import type {
  FakePaymentState,
  FakeProviderStore,
  FakeRefundState,
  FakeStoreTx,
} from './fake-provider-store.js';

type Row = { data: FakePaymentState | FakeRefundState };

/** JSON loses the Date type of `expiresAt`; restore it. */
function revivePayment(row: Row | undefined): FakePaymentState | undefined {
  if (!row) return undefined;
  const state = row.data as FakePaymentState;
  return { ...state, input: { ...state.input, expiresAt: new Date(state.input.expiresAt) } };
}

const reviveRefund = (row: Row | undefined) => row?.data as FakeRefundState | undefined;

/**
 * FAKE provider state in PostgreSQL (`fake_provider_payments`, `fake_provider_refunds`,
 * migration 0011), shared by the API and the worker like a real provider's records.
 * Development and test only: PAYMENT_PROVIDER=FAKE is refused in production by the config.
 *
 * Each store transaction is one database transaction; `payment()` takes the row lock, so
 * concurrent changes to one payment (a refund in the worker, a completion in the API) run one
 * after the other. Counters come from sequences, so event and refund ids never collide
 * between processes.
 */
export class PgFakeProviderStore implements FakeProviderStore {
  constructor(private readonly pool: pg.Pool) {}

  async transaction<T>(work: (tx: FakeStoreTx) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await work(this.operations(client));
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  private operations(client: pg.PoolClient): FakeStoreTx {
    const one = async (sql: string, params: unknown[]) =>
      (await client.query<Row>(sql, params)).rows[0];
    return {
      payment: async (id) =>
        revivePayment(
          await one(
            `SELECT data FROM fake_provider_payments WHERE provider_payment_id = $1 FOR UPDATE`,
            [id],
          ),
        ),
      paymentByIdempotencyKey: async (key) =>
        revivePayment(
          await one(`SELECT data FROM fake_provider_payments WHERE idempotency_key = $1`, [key]),
        ),
      insertPayment: async (state) => {
        const inserted = await one(
          `INSERT INTO fake_provider_payments (provider_payment_id, idempotency_key, data)
           VALUES ($1, $2, $3::jsonb)
           ON CONFLICT (idempotency_key) DO NOTHING
           RETURNING data`,
          [state.providerPaymentId, state.input.idempotencyKey, JSON.stringify(state)],
        );
        if (inserted) return revivePayment(inserted)!;
        // A concurrent create with the same key won: return its record.
        return revivePayment(
          await one(`SELECT data FROM fake_provider_payments WHERE idempotency_key = $1`, [
            state.input.idempotencyKey,
          ]),
        )!;
      },
      updatePayment: async (state) => {
        await client.query(
          `UPDATE fake_provider_payments SET data = $2::jsonb, updated_at = now()
           WHERE provider_payment_id = $1`,
          [state.providerPaymentId, JSON.stringify(state)],
        );
      },
      refund: async (id) =>
        reviveRefund(
          await one(`SELECT data FROM fake_provider_refunds WHERE provider_refund_id = $1`, [id]),
        ),
      refundByIdempotencyKey: async (key) =>
        reviveRefund(
          await one(`SELECT data FROM fake_provider_refunds WHERE idempotency_key = $1`, [key]),
        ),
      refundsOfPayment: async (id) =>
        (
          await client.query<Row>(
            `SELECT data FROM fake_provider_refunds WHERE provider_payment_id = $1
             ORDER BY created_at`,
            [id],
          )
        ).rows.map((row) => row.data as FakeRefundState),
      insertRefund: async (state) => {
        await client.query(
          `INSERT INTO fake_provider_refunds
             (provider_refund_id, idempotency_key, provider_payment_id, data)
           VALUES ($1, $2, $3, $4::jsonb)`,
          [
            state.providerRefundId,
            state.input.idempotencyKey,
            state.input.providerPaymentId,
            JSON.stringify(state),
          ],
        );
      },
      updateRefund: async (state) => {
        await client.query(
          `UPDATE fake_provider_refunds SET data = $2::jsonb, updated_at = now()
           WHERE provider_refund_id = $1`,
          [state.providerRefundId, JSON.stringify(state)],
        );
      },
      next: async (counter) => {
        const { rows } = await client.query<{ n: string }>(
          counter === 'event'
            ? `SELECT nextval('fake_provider_event_seq') AS n`
            : `SELECT nextval('fake_provider_refund_seq') AS n`,
        );
        return Number(rows[0]!.n);
      },
    };
  }
}
