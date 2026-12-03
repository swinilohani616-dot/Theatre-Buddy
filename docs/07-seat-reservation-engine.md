# 07 — Seat Reservation Engine

Module: `apps/api/src/modules/reservations` (with `payments` and `ticketing` reacting to its events).
This document defines how seats are held, booked and released so that **no seat can ever be sold twice**, under any timing, retry or failure.

## 1. Correctness principles

1. **PostgreSQL is the only authority.** Frontend state, WebSocket events, Redis and caches are hints.
2. **All-or-nothing holds.** A request for 4 seats either holds all 4 or none.
3. **One clock.** Expiry decisions compare against the database's `now()`, never an app server clock.
4. **Expiry is a predicate, not an event.** An expired hold is available the instant it expires, whether or not the sweeper has run.
5. **Defence in depth.** Row locks prevent races; CHECK constraints prevent impossible states; a partial unique index on `booking_seats` makes double booking impossible even if code is wrong.
6. **No external calls inside a database transaction.** Payment provider calls happen between short transactions, with idempotency keys and reconciliation.
7. **Every mutating endpoint is idempotent.**

## 2. Timings (defaults, per-venue configurable)

| Timer            | Default                         | Notes                                                         |
| ---------------- | ------------------------------- | ------------------------------------------------------------- |
| Hold TTL         | 8 min                           | Starts at `POST /holds`. Changing seats does **not** reset it |
| Manual extension | +2 min, once                    | `POST /holds/{id}/extend`                                     |
| Payment window   | 7 min from checkout             | Hold moves to `CHECKOUT`; seats held until `payment_deadline` |
| Webhook grace    | +2 min after `payment_deadline` | Seats stay held to absorb slow provider callbacks             |
| Absolute cap     | 20 min from hold creation       | No combination of extensions exceeds this                     |
| Sweeper interval | 15 s                            | Plus `hold:expiring` notice 60 s before expiry                |

## 3. State machines

### 3.1 Seat (per show) — `show_seats.status`

```mermaid
stateDiagram-v2
    [*] --> AVAILABLE: show scheduled
    AVAILABLE --> HELD: createHold (row locked)
    HELD --> AVAILABLE: release / replace / sweeper (held_until ≤ now)
    HELD --> HELD: acquire over EXPIRED hold by new owner
    HELD --> BOOKED: payment confirmed (same hold)
    BOOKED --> AVAILABLE: booking cancelled + refunded
    AVAILABLE --> BLOCKED: admin block
    BLOCKED --> AVAILABLE: admin unblock
```

### 3.2 Hold — `seat_holds.status`

```mermaid
stateDiagram-v2
    [*] --> ACTIVE: POST /holds
    ACTIVE --> ACTIVE: replace seats / extend
    ACTIVE --> RELEASED: DELETE /holds or new hold replaces it
    ACTIVE --> EXPIRED: expires_at ≤ now (sweeper or overwritten)
    ACTIVE --> CHECKOUT: POST /bookings
    CHECKOUT --> CONVERTED: payment succeeded → booking CONFIRMED
    CHECKOUT --> EXPIRED: payment deadline + grace passed (after reconciliation)
    CHECKOUT --> RELEASED: user abandons / payment cancelled and hold released
    CONVERTED --> [*]
    RELEASED --> [*]
    EXPIRED --> [*]
```

### 3.3 Booking — `bookings.status`

```mermaid
stateDiagram-v2
    [*] --> PENDING_PAYMENT: checkout
    PENDING_PAYMENT --> PENDING_PAYMENT: payment attempt failed (retry allowed before deadline)
    PENDING_PAYMENT --> CONFIRMED: payment.succeeded and seats still owned
    PENDING_PAYMENT --> EXPIRED: deadline + grace passed, provider confirms unpaid
    PENDING_PAYMENT --> CANCELLED: user cancels before paying
    EXPIRED --> CONFIRMED: late payment.succeeded and seats re-acquired
    EXPIRED --> REFUND_PENDING: late payment.succeeded but seats gone
    CONFIRMED --> REFUND_PENDING: customer cancel / show cancelled
    REFUND_PENDING --> REFUNDED: refund.succeeded
    CONFIRMED --> [*]
    REFUNDED --> [*]
    CANCELLED --> [*]
    EXPIRED --> [*]
```

State transitions are implemented in `domain/booking-state-machine.ts` as a pure table `(from, event) → to | error`. Every transition is applied with an **optimistic check**: `UPDATE bookings SET status = $to, version = version + 1 WHERE id = $id AND status = $from AND version = $v`. Zero rows updated means someone else moved it first; the caller re-reads and decides (usually a no-op).

## 4. Isolation level and locking strategy

**Isolation: `READ COMMITTED` + explicit row locks (`SELECT … FOR UPDATE`) + conditional updates.**

| Option                                     | Assessment                                                                                                                                                                                                                |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `READ COMMITTED` + `FOR UPDATE` ✔          | Precise: we lock exactly the seat rows in contention. Waiters re-check the row after the winner commits, so a loser sees `HELD` and fails cleanly. No serialization-failure retries to handle.                            |
| `SERIALIZABLE`                             | Also correct, but under a blockbuster rush it produces many `40001` serialization failures that must be retried, increasing latency and load exactly at peak. Kept as an alternative for low-contention admin operations. |
| Optimistic only (version column, no locks) | Correct but turns every collision into a retry loop; worse UX under contention.                                                                                                                                           |

**Deadlock avoidance:** every transaction that locks several seats locks them **in ascending `seat_id` order** (`ORDER BY seat_id FOR UPDATE`). Two overlapping requests (A,B) and (B,C) then queue on B instead of deadlocking. All transactions set `SET LOCAL lock_timeout = '2s'` and `statement_timeout = '5s'`, so a stuck transaction cannot block a show indefinitely.

**Lock scope:** seat rows only, plus the show row for the version bump, taken **last** (just before commit) so the show-row lock is held for microseconds.

## 5. Creating a hold

Use case: `application/create-hold.ts`. Pseudocode with the actual SQL:

```sql
BEGIN;  -- READ COMMITTED
SET LOCAL lock_timeout = '2s';

-- 1. Show must be on sale (plain read; status changes are rare and re-checked by admin ops)
SELECT status, hold_ttl_seconds FROM shows WHERE id = :showId;          -- 410 if not ON_SALE

-- 2. Lock the requested seats in deterministic order
SELECT seat_id, status, hold_id, held_until
FROM   show_seats
WHERE  show_id = :showId AND seat_id = ANY(:seatIds)
ORDER  BY seat_id
FOR UPDATE;
--    row count ≠ requested  → ROLLBACK, 422 SEATS_NOT_IN_SHOW

-- 3. In application code, each locked row must be logically available:
--      status = 'AVAILABLE'  OR  (status = 'HELD' AND held_until <= now())
--    If any is not → ROLLBACK, 409 SEAT_UNAVAILABLE { unavailableSeatIds }

-- 4. Previous holds whose expired seats we are taking over become EXPIRED
UPDATE seat_holds SET status = 'EXPIRED', released_at = now(), release_reason = 'EXPIRED'
WHERE  id = ANY(:overwrittenHoldIds) AND status = 'ACTIVE' AND expires_at <= now();

-- 5. Create the hold (partial unique index enforces one live hold per owner per show)
INSERT INTO seat_holds (id, show_id, user_id, guest_session_id, status, seat_count,
                        expires_at, idempotency_key)
VALUES (:holdId, :showId, :userId, :guestId, 'ACTIVE', :n,
        now() + make_interval(secs => :ttl), :idemKey);
--    unique violation on one_live_hold_per_owner_per_show → 409 HOLD_LIMIT_REACHED

INSERT INTO seat_hold_items (hold_id, show_id, seat_id) SELECT :holdId, :showId, unnest(:seatIds);

-- 6. Take the seats. The predicate repeats the availability rule: belt and braces.
UPDATE show_seats
SET    status = 'HELD', hold_id = :holdId, held_until = now() + make_interval(secs => :ttl), updated_at = now()
WHERE  show_id = :showId AND seat_id = ANY(:seatIds)
  AND  (status = 'AVAILABLE' OR (status = 'HELD' AND held_until <= now()));
--    affected rows ≠ n → ROLLBACK (cannot happen while we hold the locks; asserted anyway)

-- 7. Outbox event + version bump (last, to keep the show-row lock short)
UPDATE shows SET availability_version = availability_version + 1
WHERE  id = :showId RETURNING availability_version;            -- :v
INSERT INTO outbox_events (aggregate_type, aggregate_id, event_type, payload)
VALUES ('show', :showId, 'seats.changed', '{"version": :v, "changes": [[seatId,"H"],...]}');
COMMIT;
```

**What happens when two users click the same seat at the same moment:**

| Time | User A transaction             | User B transaction                                                                      |
| ---- | ------------------------------ | --------------------------------------------------------------------------------------- |
| t0   | `SELECT … FOR UPDATE` locks F7 | `SELECT … FOR UPDATE` on F7 → **waits**                                                 |
| t1   | Updates F7 to HELD(A), COMMIT  | (still waiting)                                                                         |
| t2   | —                              | Lock granted; PostgreSQL re-reads the committed row: `HELD`, `held_until` in the future |
| t3   | —                              | Availability check fails → ROLLBACK → `409 SEAT_UNAVAILABLE`                            |

User B's UI then refreshes the map (the 409 includes the new version) and offers alternatives.

### Replacing a hold's seats (`PUT /holds/{id}/seats`)

One transaction: lock the hold row; lock the **union** of old and new seat IDs in `seat_id` order; verify new seats are available (or already in this hold); release seats no longer wanted; take new ones; keep `expires_at` unchanged. On conflict the transaction rolls back and the old hold is untouched.

### Idempotency

`Idempotency-Key` is stored in `idempotency_keys` (`IN_PROGRESS` inserted in its own short transaction before work starts; response stored on completion). A retry with the same key returns the stored response; a retry while still running returns `409 IDEMPOTENCY_IN_PROGRESS`. `seat_holds (owner_key, idempotency_key)` is a second guard at the data level.

## 6. Checkout: hold → booking

Use case: `application/checkout.ts`.

```
BEGIN
  SELECT * FROM seat_holds WHERE id = :holdId FOR UPDATE
    → must be ACTIVE, owned by caller, expires_at > now()         else 409 HOLD_EXPIRED
  SELECT … FROM show_seats WHERE hold_id = :holdId ORDER BY seat_id FOR UPDATE
    → all rows HELD by this hold with held_until > now()           else 409 HOLD_EXPIRED
  price = pricing.compute(show prices, seats, coupon, fees, tax)    (server-side only)
    → if price.total ≠ quotedTotalMinor                             409 PRICE_CHANGED
  if coupon: SELECT … FROM coupons WHERE code = :c FOR UPDATE; check limits; INSERT coupon_redemptions (RESERVED)
  INSERT bookings (PENDING_PAYMENT, payment_deadline = least(now() + 7 min, hold.created_at + 20 min))
  INSERT booking_seats (ACTIVE, price snapshot)                     ← partial unique index guard
  UPDATE seat_holds SET status = 'CHECKOUT', expires_at = :deadline
  UPDATE show_seats SET held_until = :deadline + grace WHERE hold_id = :holdId
  INSERT outbox 'booking.created'
COMMIT
```

No seat status change is visible to other users here (seats remain `HELD`), so no version bump is needed.

## 7. Payment workflow

### 7.1 Provider abstraction

```ts
// apps/api/src/modules/payments/providers/payment-provider.interface.ts
export interface PaymentProvider {
  readonly name: 'STRIPE' | 'RAZORPAY' | 'FAKE';
  createPayment(input: {
    paymentId: string;
    bookingId: string;
    amountMinor: number;
    currency: string;
    idempotencyKey: string;
    customer: { email: string; phone?: string };
    returnUrl: string;
    expiresAt: Date;
  }): Promise<{ providerPaymentId: string; clientAction: ClientAction }>;
  getPayment(providerPaymentId: string): Promise<ProviderPaymentStatus>; // reconciliation
  cancelPayment(providerPaymentId: string): Promise<void>;
  refund(input: {
    providerPaymentId: string;
    amountMinor: number;
    idempotencyKey: string;
    reason: string;
  }): Promise<{ providerRefundId: string; status: 'PENDING' | 'SUCCEEDED' | 'FAILED' }>;
  verifyWebhook(rawBody: Buffer, headers: Record<string, string>): ProviderEvent; // throws on bad signature
}
```

Adapters map provider-specific states into our `payment_status` enum. The rest of the system never imports a provider SDK. The `FAKE` provider powers local development and E2E tests (it can simulate success, failure, delay, duplicate webhooks).

### 7.2 Sequence

```mermaid
sequenceDiagram
    autonumber
    actor U as User
    participant FE as Web app
    participant API as API (payments + reservations)
    participant PG as PostgreSQL
    participant PSP as Payment provider
    participant W as Worker

    U->>FE: Pay
    FE->>API: POST /bookings/{id}/payments (Idempotency-Key)
    API->>PG: tx1: INSERT payments(CREATED, idem key)
    API->>PSP: createPayment(idem key)  (outside any tx)
    PSP-->>API: providerPaymentId, clientAction
    API->>PG: tx2: UPDATE payments SET provider_payment_id
    API-->>FE: clientAction (SDK sheet or redirect)
    FE->>PSP: User completes payment (3DS/UPI etc.)
    PSP-->>FE: return to /checkout/pending
    FE->>API: POST …/confirm-return (only triggers a status check)
    PSP->>API: webhook payment.succeeded (signed)
    API->>PG: INSERT payment_webhook_events (UNIQUE provider_event_id)
    Note over API,PG: duplicate → unique violation → reply 200, do nothing
    API-->>PSP: 200
    API->>W: enqueue process-webhook(eventId)
    W->>PG: tx: lock payment, booking, show_seats (ordered)
    alt booking PENDING_PAYMENT and seats held by this hold
        W->>PG: payment SUCCEEDED, seats BOOKED, hold CONVERTED,<br/>booking CONFIRMED, coupon REDEEMED, version++, outbox
    else booking EXPIRED (late payment)
        W->>PG: try re-acquire same seats (create-hold logic)
        alt seats still free
            W->>PG: confirm as above
        else seats taken
            W->>PG: booking REFUND_PENDING, outbox refund.requested
            W->>PSP: refund (idempotency key refund-paymentId)
        end
    end
    W-->>FE: WS booking:status_changed CONFIRMED (via outbox relay)
    W->>W: jobs: issue tickets (QR), send email
    FE->>API: GET /bookings/{id} → CONFIRMED + tickets
```

### 7.3 Confirmation transaction (worker)

```
BEGIN
  SELECT * FROM payments WHERE id = :pid FOR UPDATE           -- serialises concurrent webhooks for one payment
  if payment.status = 'SUCCEEDED' → COMMIT (already processed; idempotent no-op)
  SELECT * FROM bookings WHERE id = :bid FOR UPDATE
  SELECT … FROM show_seats WHERE hold_id = :holdId ORDER BY seat_id FOR UPDATE
  verify amount & currency match booking.total (mismatch → flag for manual review, refund)
  UPDATE payments SET status = 'SUCCEEDED', succeeded_at = now()
  UPDATE show_seats SET status = 'BOOKED', booking_id = :bid, hold_id = NULL, held_until = NULL WHERE hold_id = :holdId
  UPDATE seat_holds SET status = 'CONVERTED'
  UPDATE bookings SET status = 'CONFIRMED', confirmed_at = now(), version = version + 1 WHERE status = 'PENDING_PAYMENT'
  UPDATE coupon_redemptions SET status = 'REDEEMED'; UPDATE coupons SET redeemed_count = redeemed_count + 1
  UPDATE shows SET availability_version = availability_version + 1 RETURNING …
  INSERT outbox: seats.changed, booking.confirmed
COMMIT
```

Note the seat state shown to others goes `H → B`. Once a booking is confirmed, nothing (not even the sweeper) can touch those rows, because every release path filters on `status = 'HELD'`.

### 7.4 Payment failure and cancellation

| Event                             | Effect                                                                                                                                                          |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `payment.failed` (card declined)  | Payment attempt `FAILED`. Booking stays `PENDING_PAYMENT`; hold stays `CHECKOUT`. The user can retry with a new attempt until the deadline.                     |
| User cancels on the provider page | Same as failed. The pending screen offers "Try again" or "Release seats".                                                                                       |
| User clicks "Release seats"       | Booking `CANCELLED`, hold `RELEASED`, seats `AVAILABLE`, coupon `RELEASED`, version++, outbox. Any in-flight provider payment is cancelled via `cancelPayment`. |
| Deadline passes with no success   | Booking expiry job (§8.2)                                                                                                                                       |

## 8. Expiry handling

### 8.1 Hold sweeper (ACTIVE holds) — every 15 s

```sql
WITH expired AS (
  SELECT ss.show_id, ss.seat_id, ss.hold_id
  FROM   show_seats ss
  JOIN   seat_holds h ON h.id = ss.hold_id AND h.status = 'ACTIVE'
  WHERE  ss.status = 'HELD' AND ss.held_until <= now()
  ORDER  BY ss.held_until
  LIMIT  1000
  FOR UPDATE OF ss SKIP LOCKED              -- never waits on rows a live transaction is using
)
UPDATE show_seats s
SET    status = 'AVAILABLE', hold_id = NULL, held_until = NULL, updated_at = now()
FROM   expired e
WHERE  s.show_id = e.show_id AND s.seat_id = e.seat_id
  AND  s.status = 'HELD' AND s.held_until <= now()      -- re-checked under the lock
RETURNING e.show_id, e.seat_id, e.hold_id;
```

Then, in the same transaction: mark those holds `EXPIRED`, bump `availability_version` once per affected show, write one outbox event per show. Loops until a batch returns fewer than 1,000 rows.

**Why this is safe against races:**

- _Sweeper vs. extension:_ the extension updates `held_until` under the same row lock. If the extension commits first, the sweeper's re-checked predicate `held_until <= now()` is false and the row is skipped. If the sweeper commits first, the extension's own check (`expires_at > now()`) fails and the user gets `409 HOLD_EXPIRED`. Both orders give a consistent result.
- _Sweeper vs. new acquirer:_ `SKIP LOCKED` means the sweeper skips rows a new hold is taking; the acquirer simply overwrites the expired hold itself.
- _Sweeper down:_ nothing breaks. Expired holds are still available to acquirers and shown as available to readers. Only the realtime "seat freed" notification is delayed. An alert fires if the sweeper has not run for 2 minutes.
- _Multiple worker instances:_ the job loop runs only on the worker holding a PostgreSQL advisory lock (leader), and `SKIP LOCKED` makes even concurrent sweepers safe.

### 8.2 Booking expiry (CHECKOUT holds) — every 30 s

For bookings with `status = 'PENDING_PAYMENT' AND payment_deadline + grace <= now()`:

1. **Reconcile first:** for each payment attempt in `CREATED`/`REQUIRES_ACTION`/`PROCESSING`, call `provider.getPayment()`. If it succeeded, run the confirmation transaction (§7.3) instead of expiring.
2. Otherwise, in one transaction: booking `EXPIRED`, `booking_seats` `RELEASED`, hold `EXPIRED`, seats `AVAILABLE` (only rows still `HELD` by this hold), coupon `RELEASED`, version++, outbox, and `cancelPayment` is queued for open attempts.

### 8.3 Late payments

Handled in §7.2: re-acquire if possible, otherwise refund automatically with reason `LATE_PAYMENT_NO_SEATS`, notify the user, and increment `orphan_payments_total` (alerting metric). The partial unique index on `booking_seats` guarantees a re-acquisition can never collide with someone else's booking.

## 9. Outbox relay

1. Every state change writes `outbox_events` in the **same transaction** (no lost events, no phantom events from rolled-back transactions).
2. An insert trigger calls `pg_notify('outbox')`; the worker wakes, reads `SELECT … WHERE published_at IS NULL ORDER BY id LIMIT 500 FOR UPDATE SKIP LOCKED`, sends realtime events to API instances via `pg_notify('live_events')`, dispatches job handlers (tickets, emails) in the worker, and sets `published_at`.
3. Delivery is **at-least-once**; consumers are idempotent (tickets unique per booking seat, emails unique per booking + template, WS deltas versioned).
4. Published rows older than 7 days are deleted by a retention job.

## 10. Testing the engine

| Test               | Setup                                                                                 | Pass criteria                                                                                                                                   |
| ------------------ | ------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Same-seat race     | 100 concurrent `createHold` for seat F7 (Testcontainers PG, real pool)                | Exactly 1 success, 99 × `SEAT_UNAVAILABLE`, no deadlock errors                                                                                  |
| Overlap race       | Concurrent holds on (A,B), (B,C), (C,A) sets, 1,000 iterations                        | No deadlocks; every seat owned by at most one hold; invariants hold                                                                             |
| Expiry takeover    | Hold, advance DB time (`SET LOCAL` via test helper / short TTL), second user acquires | Second succeeds; first hold `EXPIRED`; first user's checkout gets `HOLD_EXPIRED`                                                                |
| Sweeper vs extend  | Interleave with explicit transaction barriers                                         | Either extended and kept, or expired and released, never both                                                                                   |
| Duplicate webhooks | Same `payment.succeeded` delivered 10× concurrently                                   | One confirmation, one ticket set, one email                                                                                                     |
| Late payment       | Expire booking, sell seats to another user, then deliver success                      | First user refunded; second user's booking untouched                                                                                            |
| Invariant checker  | Runs after every integration test                                                     | `HELD ⇔ hold_id`, `BOOKED ⇔ booking_id`, no seat in two ACTIVE `booking_seats`, every CONFIRMED booking has a SUCCEEDED payment of equal amount |
| Load (k6)          | 2,000 virtual users rushing one 300-seat show                                         | p95 hold latency < 300 ms, 0 double bookings, 0 5xx                                                                                             |

The invariant checker SQL also runs in production as a scheduled job (every 5 min) with alerting. It is cheap, and it is the early-warning system for any bug that slips through.

## 11. Throughput limits and the escape hatch

Each hold transaction bumps `shows.availability_version`, which briefly serialises writes per show. Because the bump is the last statement, the show row is locked for well under 1 ms, which allows on the order of **500–1,000 hold transactions per second per show**. That is above the year-1 target (A7).

If a single show ever needs more (stadium on-sales), switch to: a global sequence for event IDs, per-seat versions in deltas instead of a contiguous per-show version, and periodic snapshot reconciliation on clients, plus a virtual waiting room in front of the seat map. This is recorded as ADR-008 in doc 10 and needs no schema rewrite.

## 12. Implementation notes (Phase 6)

What is built (holds, sweeper, outbox relay, realtime) and how it differs from the design above. Bookings, checkout and payments (§6–§8.3) are Phase 7.

**Code map.** `apps/api/src/modules/reservations/`: `domain/hold-policy.ts` (pure seat-claim rules), `application/` (one file per use case: `create-hold`, `replace-hold-seats`, `extend-hold`, `release-hold`, `get-hold`, and `hold-lifecycle` for Phase 7), `infrastructure/` (raw SQL over a `pg` client, `inReservationTransaction`, idempotency), `jobs/` (`hold-sweeper.job.ts`, `invariant-checker.job.ts`), `http/holds.controller.ts`, `index.ts` (public facade). The worker is `apps/api/src/worker.ts` + `worker-runtime.ts`; generic plumbing lives in `platform/jobs` (advisory-lock leader election, job loop), `platform/outbox` (relay) and `platform/database/pg-listener.ts`. Realtime is `modules/realtime` (Socket.IO gateway + `LISTEN live_events`).

**Schema (migrations `0007_reservations`, `0008_reservation_invariants`).** `seat_holds` and `seat_hold_items` as in doc 03 §6, plus `show_seats.hold_id → seat_holds` FK. Additions: `seat_holds.expiring_notice_for` (the expiry a `hold.expiring` notice was sent for, so it is sent once per expiry and again after an extension); CHECKs on `release_reason` and on `released_at` being set exactly for RELEASED/EXPIRED; `seat_hold_items.added_at/removed_at` (replace-seats marks dropped seats instead of deleting them, so the table stays an audit record and the current set is `removed_at IS NULL`). The invariant checker is a SQL function, `reservation_invariant_violations()`, evaluated as one statement (one snapshot, one `now()`), so concurrent traffic never produces false alarms.

**Lock order (deviation: made explicit and extended).** Every transaction takes locks in this order: (1) the caller's own `seat_holds` row; (2) `show_seats` rows in `seat_id` order; (3) other customers' holds only with `FOR UPDATE SKIP LOCKED`; (4) the `shows` row last (version bump and outbox insert in one statement). The doc's step 4 ("previous holds whose expired seats we take over become EXPIRED") therefore uses `SKIP LOCKED`: if the owner or the sweeper holds that row, it stays ACTIVE-but-lapsed, which every reader already treats as expired, and the sweeper finishes it. Create-hold first locks the caller's own live hold (one-live-hold check) before any seat, so a lapsed own hold can be closed without inverting the order. Deadlocks are thus impossible between our transactions; `inReservationTransaction` still retries a whole transaction on `40P01`, maps `lock_timeout` (2 s) to `409 SEAT_UNAVAILABLE` (seats contended, `meta.unavailableSeatIds: []`) and `statement_timeout` (5 s) to `503`.

**Sweeper (deviation).** The sweeper is three `SKIP LOCKED` steps in one transaction per batch of 1,000: release lapsed seats (joining holds with `status <> 'CHECKOUT'` instead of `= 'ACTIVE'`, because a takeover or an owner's new hold may already have marked the old hold EXPIRED while its other seats are still HELD-and-lapsed); mark lapsed ACTIVE holds EXPIRED (including holds with no seats left) with a `hold.expired` outbox event; send `hold.expiring` notices for holds expiring within 60 s. Version bumps (one per affected show, in show-id order) come last. It never waits on a lock, so it cannot block or deadlock with customers.

**Extension.** `+120 s`, once, capped at `created_at + 20 min` (computed in SQL). With the 8-minute default TTL the cap never bites; with a theatre TTL near 20 minutes or more the extension is refused (`409 EXTENSION_LIMIT`). The seats are locked and re-checked under the lock, which is what makes sweeper-vs-extend consistent (both orders are tested with barrier transactions).

**Idempotency.** `POST /shows/{id}/holds` requires `Idempotency-Key` (`400 IDEMPOTENCY_KEY_REQUIRED` if missing). The key is claimed in its own autocommit statement; the stored 201 response is written inside the hold transaction, so they commit together. Business failures (409/410/422) delete the key instead of storing the error, because a retry may legitimately succeed later. A key stuck IN_PROGRESS for more than 30 s (a crashed process) can be taken over by a retry with the same body; `seat_holds (owner_key, idempotency_key)` then returns the existing hold rather than creating a second one. Replays get a fresh `serverTime` and an `Idempotent-Replayed: true` header. Keys are kept 24 h.

**Outbox relay.** Runs only on the leader. `LISTEN outbox` wakes it, a 1 s poll is the safety net. Each batch (≤ 500, `FOR UPDATE SKIP LOCKED`, id order) is sent with `pg_notify('live_events', …)` and marked published in the same transaction. Messages are `{type, ...payload}`; above 7,900 bytes only identifying fields are sent with `truncated: true`, which the API turns into `show:resync_required`. Published events older than 7 days are deleted hourly.

**Leader election.** Session-level `pg_try_advisory_lock(0x7468656174726531)` on a dedicated connection, retried every 5 s by followers; the leader pings its session every 5 s and stops all jobs the moment the connection is lost. Graceful shutdown (SIGINT/SIGTERM) waits for in-flight jobs, then releases the lock by closing the session (15 s hard limit).

**Invariant checker.** Every 5 minutes on the leader; violations are logged at error level and exposed on the worker's `GET /health` (port `WORKER_STATUS_PORT`, 500 when violated) and on demand at `GET /api/v1/admin/reservations/invariants` (platform admins). Integration tests run it when each test file's database is dropped. Booking-related checks (§10 row "Invariant checker") arrive with the bookings table in Phase 7.

**Phase 7 facade** (`modules/reservations/index.ts`, all inside `inReservationTransaction`): `lockHoldForCheckout`, `moveHoldToCheckout`, `convertHoldToBooking`, `releaseHoldForBooking`. `show_seats.booking_id` still has no FK until the bookings table exists.

**Race tests** (`apps/api/test/integration/reservations-race.int.test.ts`, real PostgreSQL, real pool): 100 concurrent HTTP requests for one seat (exactly 1 × 201, 99 × `SEAT_UNAVAILABLE`, no 5xx); (A,B)/(B,C)/(C,A) 1,000 rounds (exactly one winner per round, no deadlock, every seat in at most one live hold); random overlapping requests from 20 customers; 5 concurrent creates by one customer (one hold, the rest `HOLD_LIMIT_REACHED`); 10 concurrent retries with one key (one hold); sweeper vs extend in both orders.

## 13. Implementation notes (Phase 7a: payments core, no database)

Phase 7a built the database-free building blocks; the checkout, booking, webhook and reconciliation endpoints that use them are Phase 7b.

| Piece                 | Where                                                                   | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| --------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pricing               | `apps/api/src/modules/bookings/domain/pricing.ts`                       | Pure `calculatePrice(seats, context, coupon?)`. Kept in the API rather than a package: the client never prices a booking (it only displays the server's quote), so nothing else needs it                                                                                                                                                                                                                                                                                                                |
| Tax base              | same                                                                    | Tax is charged on **subtotal − discount + fee** (the convenience fee is taxable). The docs/04 §8 example originally taxed the fee-less amount (28,350); it was corrected in Phase 7b to tax 29,250 and total 191,750                                                                                                                                                                                                                                                                                    |
| Rounding              | same                                                                    | Integer minor units only. Each percentage (PERCENT coupon, percentage fee, tax) is computed exactly with BigInt and rounded **half up** once; the total is the sum of the rounded parts, so `total = subtotal − discount + fee + tax` always holds (property-tested). Discount shares per seat use largest-remainder allocation                                                                                                                                                                         |
| Coupons               | same                                                                    | PERCENT is in basis points (`percentBps`, 1000 = 10 %) with an optional cap; FLAT in minor units. Rules: active, `validFrom` inclusive, `validUntil` exclusive, theatre and movie scope, minimum order on the subtotal, total and per-customer usage limits (counts passed in by the caller, read under `FOR UPDATE`). A rejected coupon is reported with a reason, never thrown                                                                                                                        |
| Convenience fee       | same                                                                    | Per booking: FLAT (`venues.convenience_fee_minor`) or PERCENT in basis points of the discounted subtotal (A9)                                                                                                                                                                                                                                                                                                                                                                                           |
| Booking state machine | `apps/api/src/modules/bookings/domain/booking-state-machine.ts`         | Table from §3.3 with named events (`PAYMENT_SUCCEEDED`, `LATE_PAYMENT_SEATS_GONE`, …). `transitionBooking()` returns a result; `nextBookingStatus()` throws `409 INVALID_STATE_TRANSITION`. `FAILED` is in the enum but unreachable, as in §3.3                                                                                                                                                                                                                                                         |
| Provider interface    | `apps/api/src/modules/payments/providers/payment-provider.interface.ts` | As §7.1, plus `status` on `createPayment`'s result, `amountRefundedMinor` and our ids on `getPayment`, and a provider-agnostic `ProviderEvent`. Errors: `PaymentProviderError` (`502 PAYMENT_PROVIDER_ERROR`, with `retryable`) and `WebhookSignatureError` (`400 WEBHOOK_SIGNATURE_INVALID`)                                                                                                                                                                                                           |
| FAKE provider         | `fake-payment.provider.ts`                                              | Deterministic ids from the idempotency key; outcomes SUCCEED, DECLINE, REQUIRE_ACTION (REDIRECT client action) and DELAY (PROCESSING until settled). Webhooks are HMAC-SHA256 signed (`fake-signature: t=…,v1=…`, 300 s tolerance). Test helpers: `complete`, `completeAction`, `settle`, `settleRefund`, `redeliver` (same event id, re-signed), `shuffle` (seeded), `setUnavailable`                                                                                                                  |
| Stripe adapter        | `stripe-payment.provider.ts`                                            | Official `stripe` SDK. PaymentIntent with `automatic_payment_methods`, amount in minor units, metadata `{ bookingId, paymentId }`, our idempotency key as Stripe's. Webhooks via `constructEvent` on the raw body. Status mapping: `requires_payment_method` → CREATED (FAILED when `last_payment_error` is set), `requires_action` → REQUIRES_ACTION, `processing`/`requires_capture` → PROCESSING, `succeeded` → SUCCEEDED (or (PARTIALLY_)REFUNDED from the expanded charge), `canceled` → CANCELLED |
| Payment deadline      | Stripe                                                                  | PaymentIntents do not expire; `expiresAt` is not sent. The booking-expiry job (§8.2) must `cancelPayment` open attempts                                                                                                                                                                                                                                                                                                                                                                                 |
| Configuration         | `PAYMENT_PROVIDER`, `STRIPE_*`                                          | `FAKE` by default; `STRIPE` requires `STRIPE_SECRET_KEY`, `STRIPE_PUBLISHABLE_KEY` and `STRIPE_WEBHOOK_SECRET`. `FAKE` is refused in production                                                                                                                                                                                                                                                                                                                                                         |

**Not verified against Stripe itself.** No Stripe keys were available, so the adapter is tested through the SDK with a mocked HTTP layer (request encoding, idempotency header, retries, error mapping) and with `stripe.webhooks.generateTestHeaderString` (valid, tampered, re-serialised, stale, wrong-secret webhooks). An end-to-end run in Stripe test mode is a Phase 7b task once keys exist.

## 14. Implementation notes (Phase 7b: checkout, payments, webhooks, tickets)

What is built on top of §6–§8 and the Phase 7a core, and where it differs from the design above.

**Code map.** `modules/bookings/` (`domain/` cancellation policy, booking reference, timings; `application/checkout.ts` quote + checkout, `booking-transitions.ts` every booking state change with its seats, coupon and tickets, `cancel-booking.ts`, `read-bookings.ts`; `infrastructure/` SQL; `http/bookings.controller.ts`; `bookings.module.ts` registers the bookings, payments and tickets controllers). `modules/payments/application/` (`payment-attempts.ts` start/latest/confirm-return, `record-payment-status.ts` the §7.3 confirmation transaction, `webhooks.ts` inbox ingest and processing, `refunds.ts`, `reconciliation.ts` booking expiry and the 5-minute reconciliation). `modules/ticketing/application/` (issue, list, QR, verify) and `modules/notifications/application/` (email queue and job). Seat changes go only through the reservations facade, which gained `releaseBookedSeats` (cancel a confirmed booking) and `rebookSeatsForLatePayment` (§8.3) and now also exports the idempotency helpers.

**Schema (migrations `0009_bookings_payments_tickets`, `0010_booking_triggers_and_invariants`).** Tables as docs/03 §6–§8 plus `notification_log`, and the `show_seats.booking_id → bookings` foreign key. Differences: `bookings.user_id` is NOT NULL (guest checkout is off, D3; no `guest_contacts` table yet) and the booking keeps `contact_email`; `booking_seats` also snapshots `category_name` and the seat's `discount_minor`; `payments.status_at` (provider time of the last applied status); the inbox has `event` (our normalised reading), `next_attempt_at` and `locked_until`; `refunds` has `PENDING → SUBMITTED → SUCCEEDED | FAILED` with retry columns; tickets store `signing_key_id` but **not** the token (Ed25519 is deterministic, so the token is re-signed from the row whenever it is shown or emailed). `0010` adds `updated_at` triggers and extends `reservation_invariant_violations()` with: BOOKED ⇔ a CONFIRMED booking listing the seat as ACTIVE, ended bookings keep no ACTIVE seats, every paid CONFIRMED booking has a SUCCEEDED payment of the same amount and currency, and only CONFIRMED bookings have VALID tickets.

**Lock order.** payment row → booking row → hold row → seat rows (seat_id order) → show row (version bump) → coupon row. Checkout has no payment or booking to lock, so it is hold → seats → coupon. Cancelling a confirmed booking records its refund without locking the payment, so the order is never inverted.

**Checkout.** `lockHoldForCheckout` → price (`calculatePrice` with the database's `now()`) → coupon `FOR UPDATE` with RESERVED + REDEEMED redemptions counted towards the limits → `COUPON_INVALID` (with `meta.reason`) before `PRICE_CHANGED` (with `meta.quote`) → payment deadline `least(now() + 7 min, hold.created_at + 20 min)` → booking (8-character Crockford reference, redrawn on a collision via `ON CONFLICT (booking_ref) DO NOTHING`) → booking seats → redemption → `moveHoldToCheckout` (grace 2 min) → outbox `booking.created`. **A zero-total booking is confirmed in the same transaction** (no payment row: `payments.amount_minor > 0`). Checking out a hold that already became a booking answers `409 INVALID_STATE_TRANSITION` with `meta.bookingId`. A rare race with an earlier customer's lapsed CHECKOUT hold (seats free by the availability rule, but their booking still lists them as ACTIVE until the expiry job runs) hits the `booking_seats_one_active` index and is reported as `409 SEAT_UNAVAILABLE`.

**Payments.** An attempt's idempotency key is `sha256(booking id, client Idempotency-Key)`, stored on the payment and sent to the provider, so a retried request reuses the row and the provider returns the same payment (no stored response is needed; Stripe's client secret is never persisted). A new attempt is refused while another is PROCESSING or SUCCEEDED; open attempts the customer abandoned are cancelled at the provider first. Provider calls never run inside a transaction.

**Recording a status (one function for webhooks, the return check and reconciliation).** Lock the payment; apply the status only if it moves forward (`domain/payment-status.ts`: CREATED < open states < SUCCEEDED < PARTIALLY_REFUNDED < REFUNDED; between open states the provider's event time decides; a success is recorded even for an attempt we had cancelled, because the money moved). On SUCCEEDED, lock the booking and: PENDING_PAYMENT → `convertHoldToBooking` → CONFIRMED + coupon REDEEMED + tickets + email queued + outbox; if the hold no longer owns every seat → EXPIRED → REFUND_PENDING and a `LATE_PAYMENT_NO_SEATS` refund; EXPIRED → re-book the same seats if all are free (CONFIRMED) else refund; CANCELLED → `CUSTOMER_CANCEL` refund; CONFIRMED/REFUND_PENDING/REFUNDED → `DUPLICATE_PAYMENT` refund. Amount or currency mismatch → refund for manual review. One automatic refund per payment (`refunds.idempotency_key = refund-<paymentId>`).

**Webhook inbox.** `POST /payments/webhooks/{provider}` verifies the signature on the raw body (`rawBody: true` in Nest; `400 WEBHOOK_SIGNATURE_INVALID`), inserts with `ON CONFLICT DO NOTHING` and `pg_notify('payment_webhooks')`, and returns `{ received: true, duplicate }`. The worker leases due rows (`FOR UPDATE SKIP LOCKED`, 60 s lease, oldest first), applies them, and retries events it cannot match yet (5 s backoff doubling to 10 min, closed with an error after 10 attempts). Refund events are matched by provider refund id, or by payment and amount.

**Expiry and reconciliation (worker, leader only).** Booking expiry every 30 s: for PENDING_PAYMENT bookings past deadline + grace, ask the provider about every open attempt first (a success confirms instead); an attempt still PROCESSING keeps the booking for up to 10 more minutes and is then left to the late-payment path; other open attempts are cancelled at the provider (if that fails, e.g. it was just paid, the booking waits for the next run); then one transaction expires the booking and releases hold, seats, booking seats and coupon. A payment the provider does not know (`resource_missing`) is recorded as CANCELLED. Reconciliation every 5 minutes checks attempts open for more than 2 minutes and refunds SUBMITTED for more than 2 minutes (through the payment's refunded amount). Refunds the provider could not take are retried every minute with backoff.

**Cancellation policy.** Unpaid bookings can always be cancelled (not while a payment is PROCESSING); confirmed bookings get a full refund until 2 hours before the show (`CANCELLATION_CUTOFF_MINUTES`), then `409 CANCELLATION_WINDOW_CLOSED`. Cancelling a confirmed booking frees the seats at once (`releaseBookedSeats`, version bump), voids its tickets and releases its coupon use. `200 CANCELLED` for unpaid, `202 REFUND_PENDING` for paid (the FAKE provider settles at once, so the booking is REFUNDED a moment later), `200 REFUNDED` for a free booking.

**Tickets.** Issued in the confirmation transaction, one per ACTIVE booking seat (`ON CONFLICT (booking_seat_id) DO NOTHING`), with a 12-character Crockford `ticket_code`. `POST /tickets/verify` checks the signature, then one conditional `UPDATE … WHERE status = 'VALID'`: concurrent scans queue on the row, exactly one is ACCEPTED, the rest ALREADY_USED with the first scan's time. Every scan, including BAD_SIGNATURE (with `ticket_id` NULL), is a `ticket_scans` row.

**Confirmation email.** The confirmation transaction inserts `notification_log (booking_id, 'BOOKING_CONFIRMATION')` with `ON CONFLICT DO NOTHING`: the email is queued exactly once however often a confirmation is replayed. The worker's job (woken by every outbox NOTIFY, 5 s poll) leases rows, renders the Phase 7a template with re-signed QR tokens, sends through `EMAIL_SENDER`, and stores only a SHA-256 of the recipient. At-least-once: a crash between sending and marking SENT can resend once.

**FAKE provider in development.** The FAKE provider is in-memory and per process. Its webhooks are delivered back into the same inbox by `FakeWebhookLoopback` (asynchronously, like real webhooks), and `POST /payments/fake/{paymentId}/complete` (FAKE only, never in production) drives the development payment page. Payments created by the API process are unknown to the worker's FAKE instance, so in development the worker's reconciliation sees them as `resource_missing` (recorded as CANCELLED after the deadline) and cannot refund them; the success path does not need the worker to call the provider. Integration tests run every job in-process with the API's provider, where all paths work. Stripe is unchanged from Phase 7a and **has not been run against real Stripe** (no keys).

**Tests.** `test/integration/checkout.int.test.ts` (pricing with tax on subtotal − discount + fee, `PRICE_CHANGED`, `COUPON_INVALID`, idempotent replay, ownership, the happy path to CONFIRMED with BOOKED seats, tickets, QR and one email, declined-then-retried card, zero total, cancel inside and outside the window, history paging, the `booking_seats_one_active` guard), `payments.int.test.ts` (bad signatures, a webhook delivered 10× concurrently plus 10 concurrent observations of one success → one confirmation, out-of-order events, an event that overtakes our own write, late payment with seats gone → refund, late payment after expiry → re-booked, duplicate charge → refund, reconciliation without a webhook, reconcile-before-expire, expiry, confirm-return, two checkouts racing for a coupon's last use), `tickets.int.test.ts` (10 concurrent scans → one ACCEPTED, wrong show, forged and garbled codes, staff-only, VOID after cancel, owner-only QR) and `checkout-worker.int.test.ts` (the worker's jobs end to end). The invariant checker runs after every file.
