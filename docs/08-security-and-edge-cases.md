# 08 — Security, Edge Cases and Technical Risks

## 1. Authentication design

| Element              | Design                                                                                                                                                                                                                                  |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Passwords            | argon2id (memory 64 MB, t=3), min length 10, checked against a breached-password list (k-anonymity API or local bloom filter)                                                                                                           |
| Access token         | JWT, 15 min, signed with EdDSA (Ed25519), `kid` header for key rotation. Claims: `sub`, `role`, `typ` (`user`/`guest`), `sid` (session id). Kept **in memory** on the client, never in localStorage                                     |
| Refresh token        | Opaque 256-bit random, stored hashed (`refresh_sessions.token_hash`), `HttpOnly; Secure; SameSite=Strict` cookie scoped to `/api/v1/auth`. Rotated on every use; reuse of an old token revokes the whole family (token theft detection) |
| Guest token          | JWT, 2 h, `typ=guest`, `sub = guestSessionId`. Unverified guest tokens can hold seats; checkout requires OTP verification (`verified=true` claim)                                                                                       |
| OTP                  | 6 digits, 10 min validity, hashed at rest, max 5 attempts, rate-limited per email/phone and IP                                                                                                                                          |
| Login protection     | Per-IP and per-account rate limits, progressive delay, temporary lock after 10 failures, identical error messages to prevent account enumeration                                                                                        |
| Social login (later) | OIDC with PKCE; linked through `auth_identities`                                                                                                                                                                                        |
| CSRF                 | Access token is a bearer header (not a cookie), so API calls are not CSRF-able. The refresh endpoint uses a `SameSite=Strict` cookie **plus** a custom header check (`X-Requested-With`)                                                |

## 2. Authorization model

- **RBAC + resource scoping**, evaluated server-side on every request:
  - `CUSTOMER`: only own holds/bookings/tickets (`owner_key` match).
  - Guest: only resources linked to its `guestSessionId` / verified `guest_contact_id`.
  - `STAFF` with `venue_staff_roles`: only resources under those venues. `VenueScopeGuard` resolves the venue of the target resource (show → hall → venue) and checks the role.
  - `PLATFORM_ADMIN`: everything, still audited.
- **Ownership checks are in the query**, not after loading: `WHERE id = :id AND owner_key = :caller` so a missing row and a forbidden row both return `404` (no ID probing).
- UUIDv7 IDs are not secret, so security never relies on unguessable IDs.

## 3. Application security checklist

| Area             | Control                                                                                                                                                                                                          |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Input validation | Zod schemas at every boundary (HTTP, WS, webhooks, jobs). Unknown fields stripped. Array limits (`seatIds` max 10)                                                                                               |
| SQL injection    | Parameterised queries only (Drizzle); raw SQL via tagged templates. Lint rule bans string-concatenated SQL                                                                                                       |
| XSS              | React escaping; strict CSP (`script-src 'self'`); admin-entered text rendered as text, never HTML                                                                                                                |
| Transport        | HTTPS only, HSTS, secure cookies, TLS to DB and Redis                                                                                                                                                            |
| Headers          | helmet: CSP, `X-Content-Type-Options`, `Referrer-Policy`, frame-ancestors none (except payment provider requirements)                                                                                            |
| Secrets          | Platform secret manager; no secrets in repo; separate keys per environment; JWT/QR signing keys rotated with `kid`                                                                                               |
| PII              | Minimal collection; emails/phones redacted in logs; encrypted at rest (managed DB encryption); GDPR/DPDP-style export and delete for users (bookings anonymised, financial records retained as legally required) |
| Payments         | No card data ever touches our servers (provider-hosted fields/redirect): keeps PCI scope at SAQ-A. Webhook signatures verified on the **raw** body; amounts verified against our booking                         |
| Bots / scalping  | Hold rate limits per owner and IP, one live hold per owner per show, max seats per booking, optional bot protection (Turnstile/hCaptcha) on hold creation during high-demand on-sales                            |
| Admin            | Separate SPA origin, mandatory 2FA (TOTP) for staff and admins, short session lifetime, every mutation in `audit_logs`                                                                                           |
| Dependencies     | Renovate + `pnpm audit` in CI, lockfile committed, SBOM generated at build                                                                                                                                       |
| WebSockets       | Origin check, token auth on connect, per-socket rate limit on subscribe events, max rooms per socket, private rooms (`hold:{id}`, `user:{id}`) authorised on join                                                |

## 4. Edge case analysis

### 4.1 Concurrent booking attempts

**Risk:** two users hold or book the same seat.
**Handling:** seat rows locked with `SELECT … FOR UPDATE` in `seat_id` order; availability re-checked under lock; loser gets `409 SEAT_UNAVAILABLE` with the conflicting seat IDs and the new `availabilityVersion`. CHECK constraints make impossible seat states unstorable, and the partial unique index `booking_seats (show_id, seat_id) WHERE status = 'ACTIVE'` makes double booking impossible even with buggy code (doc 07 §5).
**UX:** the conflicting seats flash and turn grey; group users get re-computed suggestions automatically.

### 4.2 Expired seat locks

**Risk:** an expired hold blocks a seat, or a seat is released while its owner is paying.
**Handling:** expiry is a predicate (`held_until <= now()` = available) evaluated with the DB clock, so expired holds never block anyone, even if the sweeper is late. Holds in `CHECKOUT` are extended to the payment deadline + grace, and the booking-expiry job **reconciles with the payment provider before releasing** (doc 07 §8). The client shows a countdown based on `expiresAt` corrected by measured server clock offset, warns at 60 s, and offers a one-time extension.

### 4.3 Payment succeeds but booking confirmation fails

**Risk:** money taken, no booking (worst customer outcome).
**Handling:**

1. The webhook is stored durably **before** acknowledging. Processing is a retried job (exponential backoff, 10 attempts), so transient DB failures self-heal.
2. If confirmation fails because seats are gone (late payment), the system re-acquires if possible, otherwise refunds automatically (`LATE_PAYMENT_NO_SEATS`) and emails the user.
3. A reconciliation job every 5 min lists provider payments in `SUCCEEDED` whose booking is not `CONFIRMED`/`REFUND_*` and replays them. Missed webhooks are caught the same way.
4. `orphan_payments_total > 0` pages on-call. Ops dashboard lists them with a one-click "replay" or "refund".

### 4.4 Payment fails after seats are locked

**Handling:** payment attempt → `FAILED`; booking stays `PENDING_PAYMENT`; seats stay held until the deadline so the user can retry with another method. If the user gives up (or the deadline passes), seats are released, coupon redemption released, version bumped, and other users see them free immediately.

### 4.5 Duplicate payment callbacks

**Handling:** `payment_webhook_events (provider, provider_event_id)` is UNIQUE: duplicates are acknowledged with 200 and dropped. Processing locks the `payments` row and exits if already in the target state. Distinct events for the same outcome (e.g. `payment.captured` and `order.paid`) converge because transitions are idempotent. **Duplicate charges** (two successful payments for one booking, e.g. user paid twice in two tabs) are detected and the extra payment is auto-refunded with reason `DUPLICATE_PAYMENT`.

### 4.6 Users refreshing during checkout

**Handling:** all checkout state is server-side and resumable. `GET /shows/{id}/seat-map` returns `myHold` for the owner; `GET /bookings/{id}` returns status and the latest payment attempt. The checkout URL contains the booking ID, so a refresh restores the same step. Re-submitting "Pay" reuses the same `Idempotency-Key` (persisted in `sessionStorage` per booking) so it cannot create a second intent. A second tab sees the same hold (one live hold per owner per show).

### 4.7 Network disconnection

**Handling:** all mutation calls are idempotent and retried by the client with the **same** Idempotency-Key (TanStack Query mutation retry with backoff). If a `POST /holds` response is lost, the retry returns the original result instead of failing with "seat unavailable" against itself. The UI shows an offline banner and disables new mutations until connectivity returns; the countdown keeps running from `expiresAt`.

### 4.8 WebSocket disconnection

**Handling:** Socket.IO reconnects with exponential backoff. On reconnect the client sends `show:subscribe { knownVersion }`; the server replies `resync: true` if versions differ and the client refetches the snapshot (or delta). While disconnected, a "Live updates paused" indicator is shown and the map is refreshed via HTTP polling every 10 s. Correctness never depends on WebSockets: every hold is validated by the database.

### 4.9 Stale seat availability

**Handling:** every snapshot and delta carries `availabilityVersion`; gaps trigger a resync. Selection of a seat that turned out to be taken gets a fast `409` with the actual state. Snapshots are `no-store`; the static layout is cached separately. On tab refocus (`visibilitychange`), the client revalidates.

### 4.10 Unauthorized booking access

**Handling:** ownership enforced in queries (404 on mismatch). Guest access to a booking requires the booking reference **and** an OTP sent to the booking email (`/bookings/lookup`). Ticket QR codes are signed and verified at the door; knowing a booking ID is not enough to get tickets. Rate limits on lookup endpoints stop enumeration. Staff access is venue-scoped and audited.

### 4.11 Invalid seat coordinates

**Handling:** layouts are validated at save and publish (bounds, overlaps, in front of screen, monotonic rows/indices; doc 05 §3.6). Published layouts are immutable and protected by a trigger. Clients validate again with the same `venue-geometry` function before rendering. Invalid seats disable seat-view for that seat (booking still works) and report to Sentry with the layout ID.

### 4.12 Incorrect 3D camera positioning

**Handling:** camera position is computed only by `venue-geometry.seatEye()`, which returns a `Result` and rejects NaN, out-of-bounds or behind-screen positions. Seat-view mode forbids translation. Golden tests on fixture halls assert exact eye positions and look targets; Playwright screenshot tests catch visual regressions; a "Report a wrong view" link in the viewer lets venue staff flag problems with the seat ID attached.

### 4.13 Additional cases

| Case                                         | Handling                                                                                                                                                                   |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Show cancelled with active holds/bookings    | Admin cancel → transaction releases all holds; bookings → `REFUND_PENDING`; refunds queued per payment; `show:status_changed` event; emails                                |
| Show time edited after sales open            | Not allowed (only before `sales_open_at`); otherwise cancel and reschedule with customer notification                                                                      |
| Price changed while user holds seats         | Price is taken at checkout; `PRICE_CHANGED` if it differs from the quote the user saw                                                                                      |
| Coupon raced by two users at its usage limit | Coupon row locked `FOR UPDATE` in checkout; second gets `COUPON_INVALID`                                                                                                   |
| Clock skew on client                         | Countdown uses `serverTime` from responses and WS ping offset                                                                                                              |
| Same user, two devices                       | One live hold per show; second device sees and continues the same hold                                                                                                     |
| Seat broken on the day                       | Admin blocks seat (only if `AVAILABLE`); if booked, the admin "move booking" tool reassigns within the same category inside a transaction                                  |
| Daylight-saving changes                      | All times UTC; display in venue timezone via IANA zone                                                                                                                     |
| Provider outage                              | Payment intent creation fails with `502`; hold preserved; banner shows "Payments temporarily unavailable"; circuit breaker stops hammering the provider                    |
| DB failover during a hold                    | The transaction aborts; the client retries with the same idempotency key; no partial state thanks to atomic commits                                                        |
| Redis outage                                 | Realtime and queues degrade (clients fall back to polling, sweeper is a DB query that can also be triggered by a DB-side `pg_cron` backup). Booking correctness unaffected |

## 5. Ticket QR security

The QR contains a compact signed token: `v1.<base64url(payload)>.<base64url(Ed25519 signature)>`, payload `{ tid, sid (show), seat, bref, iat }`. Verification at the door checks the signature (works offline with the public key), then marks the ticket `USED` online (`UPDATE tickets SET status='USED' WHERE id=:id AND status='VALID'`). The first scan wins; later scans return `ALREADY_USED` with the first scan time. Cancelled bookings set tickets `VOID`.

## 6. Technical risk register

| #   | Risk                                                                    | Likelihood | Impact   | Mitigation                                                                                                                        |
| --- | ----------------------------------------------------------------------- | ---------- | -------- | --------------------------------------------------------------------------------------------------------------------------------- |
| R1  | Double booking due to a concurrency bug                                 | Low        | Critical | Row locks + CHECKs + partial unique index + race tests + production invariant checker                                             |
| R2  | Payment taken without booking (orphan payment)                          | Medium     | High     | Durable webhook inbox, retried jobs, reconciliation, auto-refund, alerting                                                        |
| R3  | Blockbuster on-sale overloads one show (hot rows, WS fan-out)           | Medium     | High     | Short transactions, version bump last, load tests at 2× target, rate limits, optional waiting room (ADR-008)                      |
| R4  | 3D view too slow on low-end phones                                      | High       | Medium   | Lazy chunk, instancing, quality tiers, SVG fallback, performance budget enforced in CI (bundle size check)                        |
| R5  | Inaccurate hall measurements make the 3D view misleading                | High       | Medium   | Layout editor with validation, "measured by" metadata, staff review before publish, disclaimer text, "Report wrong view" feedback |
| R6  | Layout editor complexity (curves, balconies, staggering) explodes scope | High       | Medium   | v1 editor supports straight/curved rows, sections, aisles, pillars; CSV import for anything else                                  |
| R7  | Payment provider lock-in                                                | Low        | Medium   | Provider interface, our own payment state, provider-agnostic events                                                               |
| R8  | Realtime fan-out costs at scale                                         | Medium     | Low      | Compact deltas, rooms per show, Redis adapter; move to a managed realtime service only if needed                                  |
| R9  | Team unfamiliar with PostgreSQL locking semantics                       | Medium     | High     | This document, code review checklist, centralised `reservations` module (no ad-hoc seat writes elsewhere)                         |
| R10 | Scope creep into a full venue-management suite                          | Medium     | Medium   | Roadmap gates; out-of-scope list in doc 01                                                                                        |
| R11 | Guest checkout abuse (hoarding seats anonymously)                       | Medium     | Medium   | Guest token required to hold, IP + device limits, one live hold per owner per show, bot challenge during peaks                    |

## 7. Implementation notes (Phase 2)

- **Passwords:** argon2id (64 MiB, t=3, p=1). The policy is shared by browser and API (`packages/contracts/src/auth.ts`): 10–128 characters, not in a small list of the most common passwords, and not containing the email name. The full breached-password check (k-anonymity) remains planned for Phase 9.
- **Timing:** logins for unknown emails verify against a dummy hash, so response time does not reveal which emails have accounts. Unknown email and wrong password return identical responses.
- **Suspension:** revealed only to someone who supplies the correct password; existing refresh sessions stop working immediately.
- **Signing keys:** `AUTH_JWT_PRIVATE_KEY` (Ed25519) is mandatory in production; `pnpm auth:keygen` generates one. Development uses an ephemeral key.
- **Rate limiting:** in-memory per API instance (ADR-014). Shared counters are needed once several instances run (Phase 9).
- **Audit:** every admin write records the actor, request ID and IP in `audit_logs` inside the same transaction; rejected writes leave no audit row (tested).
- **Open redirects:** the sign-in page only follows `?next=` values that are paths on this site.

## 8. Implementation notes (Phase 7a: ticket QR codes and payment webhooks)

- **Token format:** `v1.<base64url(payload JSON)>.<base64url(Ed25519 signature)>`. The signature covers `v1.<payload>`, so the version cannot be swapped. The payload is `{ kid, tid, sid, seat, bref, iat }`. `kid` sits in the payload (there is no separate header segment): it is the first 8 base64url characters of the SHA-256 of the public key. Ticket and show UUIDs are packed as 22-character base64url to keep the QR small.
- **Size:** about 260 characters → **QR version 12 (65 × 65 modules) at error correction M**. The worst case (11-character seat label, 12-character booking reference) also fits version 12. A binary payload would reach version 9, but the readable JSON payload documented in §5 was kept.
- **Verification** (`TicketSigner.verify`) never throws and returns `VALID`, `WRONG_SHOW` (genuine ticket, other show), `BAD_SIGNATURE`, `UNKNOWN_KEY` or `MALFORMED`. Non-canonical base64url, unknown payload fields, bad packed IDs and tokens over 512 characters are `MALFORMED`. The scanner API maps `UNKNOWN_KEY` and `MALFORMED` to `BAD_SIGNATURE` (docs/04 §10).
- **Keys and rotation:** `TICKET_SIGNING_PRIVATE_KEY` (Ed25519, PKCS#8) is required in production and generated by `pnpm auth:keygen`, which now prints a JWT key, a ticket key and the ticket public key. Development uses an ephemeral key. To rotate, put the old public key in `TICKET_VERIFY_PUBLIC_KEYS` (comma-separated PEMs) and replace the private key. Old tickets keep verifying until the old key is removed from the list.
- **QR images:** `qrcode` renders SVG (web and `qr.svg`) and PNG (email).
- **Email:** QR codes are inline PNG attachments referenced by Content-ID, because Gmail and Outlook do not render SVG or `data:` images. All customer, admin and catalog text is HTML-escaped, links must be http(s), and subjects have control characters removed.
- **Webhooks:** both providers verify the signature over the raw body with a 300 s timestamp tolerance (replay window), and a failure is `400 WEBHOOK_SIGNATURE_INVALID`. The Phase 7b controller must read the raw body (not re-serialised JSON); a test confirms that re-serialised JSON fails verification.
- **Payment providers in production:** the FAKE provider is refused when `NODE_ENV=production`, because it would issue tickets without payment.
