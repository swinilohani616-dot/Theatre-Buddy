import type {
  CreatePaymentInput,
  PaymentStatus,
  RefundInput,
  RefundStatus,
} from './payment-provider.interface.js';

/**
 * Where the FAKE provider keeps its "remote" state (Phase 8B). In memory it lived per process,
 * so the worker could not see payments the API had created. The PostgreSQL store makes the
 * simulated provider behave like a real, shared one; the in-memory store remains for unit
 * tests that construct the provider directly.
 */

export type FakeOutcome = 'SUCCEED' | 'DECLINE' | 'REQUIRE_ACTION' | 'DELAY';

export interface FakePaymentState {
  providerPaymentId: string;
  input: CreatePaymentInput;
  outcome: FakeOutcome;
  status: PaymentStatus;
  amountRefundedMinor: number;
  failure: { code: string; message: string } | null;
}

export interface FakeRefundState {
  providerRefundId: string;
  input: RefundInput;
  status: RefundStatus;
}

/** Operations inside one store transaction (serialised per store). */
export interface FakeStoreTx {
  /** The payment, locked until the transaction ends. */
  payment(providerPaymentId: string): Promise<FakePaymentState | undefined>;
  paymentByIdempotencyKey(key: string): Promise<FakePaymentState | undefined>;
  /** Inserts; if the idempotency key is taken (a concurrent create), returns the stored one. */
  insertPayment(state: FakePaymentState): Promise<FakePaymentState>;
  updatePayment(state: FakePaymentState): Promise<void>;
  refund(providerRefundId: string): Promise<FakeRefundState | undefined>;
  refundByIdempotencyKey(key: string): Promise<FakeRefundState | undefined>;
  refundsOfPayment(providerPaymentId: string): Promise<FakeRefundState[]>;
  insertRefund(state: FakeRefundState): Promise<void>;
  updateRefund(state: FakeRefundState): Promise<void>;
  /** Next value of a counter shared by every process using the store (event and refund ids). */
  next(counter: 'event' | 'refund'): Promise<number>;
}

export interface FakeProviderStore {
  transaction<T>(work: (tx: FakeStoreTx) => Promise<T>): Promise<T>;
}

const clone = <T>(value: T): T => structuredClone(value);

/**
 * Per-process store. Transactions run one at a time, so a read-modify-write never interleaves
 * with another; a failed transaction leaves nothing behind.
 */
export class InMemoryFakeProviderStore implements FakeProviderStore {
  private payments = new Map<string, FakePaymentState>();
  private refunds = new Map<string, FakeRefundState>();
  private counters = { event: 0, refund: 0 };
  private queue: Promise<unknown> = Promise.resolve();

  transaction<T>(work: (tx: FakeStoreTx) => Promise<T>): Promise<T> {
    const run = async () => {
      // Work on copies; publish them only if the transaction succeeds.
      const payments = new Map(this.payments);
      const refunds = new Map(this.refunds);
      const counters = { ...this.counters };
      const tx: FakeStoreTx = {
        payment: (id) => Promise.resolve(clone(payments.get(id))),
        paymentByIdempotencyKey: (key) =>
          Promise.resolve(
            clone([...payments.values()].find((p) => p.input.idempotencyKey === key)),
          ),
        insertPayment: (state) => {
          const existing = [...payments.values()].find(
            (p) => p.input.idempotencyKey === state.input.idempotencyKey,
          );
          if (existing) return Promise.resolve(clone(existing));
          payments.set(state.providerPaymentId, clone(state));
          return Promise.resolve(clone(state));
        },
        updatePayment: (state) => {
          payments.set(state.providerPaymentId, clone(state));
          return Promise.resolve();
        },
        refund: (id) => Promise.resolve(clone(refunds.get(id))),
        refundByIdempotencyKey: (key) =>
          Promise.resolve(clone([...refunds.values()].find((r) => r.input.idempotencyKey === key))),
        refundsOfPayment: (id) =>
          Promise.resolve(
            [...refunds.values()].filter((r) => r.input.providerPaymentId === id).map(clone),
          ),
        insertRefund: (state) => {
          refunds.set(state.providerRefundId, clone(state));
          return Promise.resolve();
        },
        updateRefund: (state) => {
          refunds.set(state.providerRefundId, clone(state));
          return Promise.resolve();
        },
        next: (counter) => Promise.resolve(++counters[counter]),
      };
      const result = await work(tx);
      this.payments = payments;
      this.refunds = refunds;
      this.counters = counters;
      return result;
    };
    const result = this.queue.then(run, run);
    this.queue = result.catch(() => undefined);
    return result;
  }
}
