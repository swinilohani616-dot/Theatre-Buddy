# 09 — Development Roadmap

Theatre Buddy is built in ten phases (0–9), **in this exact order**. Each phase ends with:

- verification (tests run and passing, plus a manual check of the deliverable);
- a completion report;
- an update to [PROJECT_PROGRESS.md](../PROJECT_PROGRESS.md).

The next phase starts only after approval.

## Dependency notes for this order

| Concern                                                 | How the order handles it                                                                                                                                                                                                                                                  |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 3D (Phase 5) comes before reservations (Phase 6)        | Fine: 3D depends only on layout geometry (Phase 3), not on holds. Seat-state colours in 3D use the same store as the 2D map, so holds appear in 3D automatically once Phase 6 lands                                                                                       |
| Seat coordinates are needed by 2D, group seating and 3D | `packages/venue-geometry` is built at the **start of Phase 3** and seeds generate real coordinates. Phases 4 and 5 consume them without schema changes                                                                                                                    |
| Booking state machine                                   | Holds (Phase 6) and bookings/payments (Phase 7) are separate tables and modules, so Phase 6 is complete and testable without payments                                                                                                                                     |
| Redis                                                   | **Not needed until Phase 9.** Background jobs run as database-driven loops in the worker (`FOR UPDATE SKIP LOCKED`), Socket.IO runs single-instance, and rate limiting is in-memory. Redis arrives with multi-instance deployment (Socket.IO adapter, shared rate limits) |
| Admin UI (Phase 8)                                      | Phases 2–7 build the **admin APIs** they need (tested via API tests) and seed data. Phase 8 builds the admin interface on top                                                                                                                                             |

```mermaid
flowchart LR
    P0[P0 Planning] --> P1[P1 Foundation]
    P1 --> P2[P2 Auth + discovery]
    P2 --> P3[P3 2D seat map + geometry]
    P3 --> P4[P4 Group seating]
    P4 --> P5[P5 3D seat view]
    P5 --> P6[P6 Reservation engine]
    P6 --> P7[P7 Payments + tickets]
    P7 --> P8[P8 Admin dashboard]
    P8 --> P9[P9 Testing + deployment]
```

Indicative effort for one full-time developer working with Claude Code: P1 ≈ 3 days, P2 ≈ 5, P3 ≈ 5, P4 ≈ 3, P5 ≈ 6, P6 ≈ 6, P7 ≈ 5, P8 ≈ 6, P9 ≈ 5.

---

## Phase 0 — Repository inspection and planning ✅

**Deliverables:** docs 01–11, Mermaid diagrams, database entities, API contracts, this roadmap, `PROJECT_PROGRESS.md`.
**Verification:** documents cross-checked for consistency (paths, phase order, timings, table names).

## Phase 1 — Project foundation

**Features**

- pnpm workspace: `apps/web`, `apps/api`, `packages/contracts`. (`venue-geometry` and `group-seating` are created in Phases 3 and 4 with real content, not as empty placeholders.)
- TypeScript strict everywhere, shared `tsconfig.base.json`, ESLint + Prettier.
- `apps/api`: NestJS `main.ts` (the `worker.ts` process arrives in Phase 6 with its first job); Zod-validated config from env; pino logging with request IDs and redaction; problem+json error filter; `/health/live`, `/health/ready`.
- PostgreSQL 18 via `infra/docker/docker-compose.yml` (plus Mailpit); Drizzle ORM, migration tooling, first migration (extensions, `users`, `outbox_events`, `audit_logs`, `idempotency_keys`). The seed runner arrives in Phase 2 with the first seed data.
- `apps/web`: Vite + React + Tailwind with the design-system tokens from doc 11, app shell (header, footer, dark theme), router, TanStack Query, error boundary, typed API client, health check on a status page.
- `packages/contracts`: error codes, problem+json schema, pagination, money types.
- `.env.example`, root scripts: `dev`, `build`, `test`, `lint`, `typecheck`, `db:migrate`, `db:seed`.

**Dependencies:** Docker daemon running.
**Deliverable:** `pnpm dev` starts web + api against a migrated database; the web app displays live API health.
**Tests:** config validation unit tests; error filter tests (domain error → correct status/code); integration test that migrations apply to a clean DB and roll forward idempotently; web smoke test (Vitest + Testing Library) that the shell renders; `typecheck` and `lint` clean.

## Phase 2 — Authentication and theatre discovery

**Features**

- Auth: register, login, logout, refresh-token rotation with reuse detection, argon2id hashing, rate limiting, `/me` profile view/edit, roles (`CUSTOMER`, `STAFF`, `PLATFORM_ADMIN`), guards.
- Catalog backend: cities, theatres (venues) with amenities and images, halls; events (movies); shows with category prices and the hall-overlap exclusion constraint; admin APIs to create and manage them.
- Discovery APIs: theatre search and filters, events with filters, show times by theatre and date, combined quick search (full-text + trigram).
- Seeds: 2 cities, 4 theatres, 8 halls, fictional movies with original artwork, a week of shows.
- Web: landing page, login/register, profile, theatre list with filters, theatre detail (halls, amenities, location), movie detail with show times by theatre, show-time picker with prices; loading, empty and error states everywhere.

**Modules:** `identity`, `catalog`, `shows`, `audit`; web `features/auth`, `features/discovery`.
**Deliverable:** users can register, log in and explore real theatres, movies and show times from the database.
**Tests:** auth unit + API tests (wrong password, duplicate email, token rotation, refresh reuse revokes family, lockout); authorization matrix (customer cannot call admin APIs); search tests (filters, typo tolerance); DB tests (overlapping show rejected); component tests for list/empty/error states.

## Phase 3 — 2D seat selection

**Features**

- `packages/venue-geometry`: coordinate system, row/seat generation (straight, curved, aisles, staggering), layout validation, view metrics and view score (doc 05).
- Layouts backend: layout versions, sections, rows, seats, elements, screen; publish with validation; `show_seats` created when a show is scheduled; seeds generate realistic layouts (standard, premium and recliner sections, wheelchair spaces).
- APIs: `GET /layouts/{id}` (immutable, cacheable), `GET /shows/{id}/seat-map` (compact states + version).
- Web `features/seat-map`: SVG renderer drawn to scale from coordinates, row labels, seat numbers on zoom, category colours, state styles (doc 11), legend, zoom/pan/pinch, keyboard navigation, screen-reader labels, selection store (max seats, adjacency highlight), price summary bar, responsive layout (bottom sheet on mobile).

**Deliverable:** users interact with real seat data from PostgreSQL. Seats that are booked or blocked in the DB render as unavailable.
**Tests:** geometry unit + property tests (no overlaps, ordering matches x, curved-row maths); layout publish validation tests; seat-map API tests; component tests (state rendering, selection rules, max seats); axe accessibility check; Playwright screenshot of a fixture hall at mobile and desktop sizes.

## Phase 4 — Intelligent group seating

**Features**

- `packages/group-seating`: contiguous window scan, two-block splits, nearest-cluster fallback, scoring with preferences (best view, balanced, lowest price), budget and category filters, orphan-seat penalty, diversity, reasons (doc 06).
- `POST /shows/{id}/group-recommendations`.
- Web `features/group-seating`: group size stepper, preference chips, ranked suggestion cards with price and reasons, highlight on the map, "Use these seats".

**Deliverable:** working group finder that handles full and fragmented halls.
**Tests:** fixture tests for known patterns; property-based tests (only available seats, true adjacency, no duplicates, sorted, deterministic); benchmark on a synthetic 3,000-seat hall; API tests; component tests.

## Phase 5 — 3D theatre experience

**Features**

- Three.js + React Three Fiber + drei, lazy-loaded `features/seat-view-3d`.
- Procedural auditorium from the same layout payload: floor, risers, walls, screen platform, screen (flat/curved), side aisles, instanced seats coloured by category/state, pillars, lighting.
- Camera rig: orbit mode, seat-perspective mode at the seat's eye position looking at the screen centre, animated transitions, reset camera, fullscreen, previous/next seat, fit-screen toggle.
- Metrics panel: distance, distance in screen widths, horizontal viewing angle, off-axis angle, neck angle, obstruction %, view score.
- 2D ↔ 3D sync ("View from seat" on the map; picking a seat in 3D selects it in 2D); deep link `?view=B7`.
- Loading states, quality tiers, WebGL-unsupported/context-lost SVG fallback.

**Deliverable:** selecting B7 in 2D and opening the 3D view shows the screen from B7's actual coordinates, with correct metrics.
**Tests:** golden tests for eye positions, look targets and metrics on fixture halls; contract test (3D positions projected top-down equal 2D positions); Playwright screenshots for canonical seats (front-left, centre, back-right, behind a pillar); fallback test with WebGL disabled; bundle-size budget check; manual check on a phone-sized viewport and a real phone.

## Phase 6 — Real-time reservation engine

**Features**

- `seat_holds`, `seat_hold_items` and the remaining `show_seats` constraints (migration).
- Create, replace, extend and release holds; all-or-nothing; ordered `FOR UPDATE` locking; one live hold per owner per show; idempotency keys (doc 07).
- Countdown with server time; expiry as a predicate; worker sweeper (`SKIP LOCKED`); outbox + `LISTEN/NOTIFY` relay.
- Socket.IO gateway: `show:{id}` rooms, versioned deltas, resync on gaps, `hold:expiring`/`hold:expired`.
- Web: hold on "Continue", countdown banner, conflict handling (seats flash and new suggestions appear), offline banner, reconnect and resync, idempotent retries.
- Production invariant-checker job.

**Deliverable:** reliable holds with live updates across browsers.
**Tests:** race tests (100 concurrent holds on one seat → exactly one winner; overlapping sets → no deadlocks); expiry takeover; sweeper vs extend; idempotent retry after a lost response; Playwright two-browser test (one wins, the other sees the seat locked within 1 s); WebSocket disconnect/reconnect resync test; network-offline test; invariant checker after every integration test.

## Phase 7 — Payment and tickets

**Features**

- Checkout: quote, server-side price calculation (subtotal, fees, tax, coupon), `PENDING_PAYMENT` booking, booking summary page.
- Payment provider interface; **Stripe test-mode** adapter (Payment Element, hosted fields, so card data never touches our servers) and a FAKE provider for automated tests; webhook inbox with signature verification; confirmation transaction; failure, cancel and retry; late-payment handling; reconciliation job.
- Booking confirmation page; QR tickets (Ed25519-signed tokens); booking history and detail; confirmation email via Mailpit in development.
- `POST /tickets/verify` for staff.

**Deliverable:** a complete booking journey from show selection to QR ticket.
**Tests:** booking state machine unit tests; webhook duplicate and out-of-order tests; late-payment refund test; Stripe test-mode end-to-end with test cards (success, decline, 3-D Secure); QR verify tests (valid, used, void, tampered); Playwright full journey.

## Phase 8 — Admin dashboard

**Features** (lazy `/admin` area, role-guarded)

- Overview: today's shows, occupancy, sales.
- Theatres and halls CRUD.
- Layout editor: row generator (count, seats per segment, aisles, pitch, riser, curve), sections and categories, wheelchair spaces, pillars; live 2D preview and 3D preview; validation report; publish new version.
- Shows: schedule (with recurrence), pricing grid, open/close sales, cancel show (mass refund).
- Bookings: search, detail, refund.
- Live seat monitor (reuses the seat map with live updates) and seat blocking.
- Users: search, view, change role, suspend/reactivate.
- Audit log viewer.

**Deliverable:** an operator can run theatres without engineering help.
**Tests:** authorization matrix for every admin endpoint; Playwright admin journeys (create hall → publish layout → schedule show → see it on the customer site); audit log completeness test; layout editor validation tests.

## Phase 9 — Testing, optimisation and deployment

**Activities**

- Fill coverage gaps (target ≥ 85% on `reservations`, `payments`, `group-seating`, `venue-geometry`).
- Load test with k6 (2,000 virtual users on one show); query review (`EXPLAIN ANALYZE`); index tuning.
- Responsive and cross-browser pass (iOS Safari, Android Chrome, desktop Chrome/Firefox/Safari); Lighthouse performance and accessibility targets (≥ 90).
- Security review against OWASP ASVS L2 (doc 08), dependency audit, header and CSP check.
- Add Redis (Socket.IO adapter, shared rate limits) and run 2 API instances; observability (OpenTelemetry, Sentry, dashboards, alerts); runbooks.
- Production deployment: Dockerfiles, CI/CD (GitHub Actions), managed PostgreSQL with backups, static hosting for the SPA, environment secrets, migration strategy (expand → migrate → contract).

**Deliverable:** deployment-ready application with a passing test suite and launch checklist.

## Definition of done (every phase)

- All tests for the phase written, run, and passing; failures fixed before moving on.
- `typecheck` and `lint` clean.
- API contract updated in `packages/contracts`; frontend and backend compile against it.
- Migrations committed; seeds updated.
- Docs updated where behaviour changed.
- Phase completion report written into `PROJECT_PROGRESS.md` (the 10 questions from the brief).
