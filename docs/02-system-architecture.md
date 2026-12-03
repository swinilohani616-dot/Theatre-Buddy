# 02 — System Architecture

## 1. Architectural style: modular monolith

**Decision:** one backend codebase, deployed as **two process types from the same build**:

| Process  | Entry point                                                     | Responsibility                                                                                   |
| -------- | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `api`    | `apps/api/src/main.ts`                                          | REST API + Socket.IO gateway. Stateless, horizontally scalable.                                  |
| `worker` | `apps/api/src/worker.ts` (added in Phase 6, with the first job) | Background jobs: hold expiry sweeper, outbox relay, payment reconciliation, emails, ticket PDFs. |

Both processes share modules, database and configuration. Splitting the _process_ (not the codebase) gives isolation where it matters (slow jobs cannot starve request handling) without the operational cost of microservices.

**Why not microservices:** the hardest problem in this system, seat allocation, needs ACID transactions that touch shows, seats, holds, bookings and payments together. Splitting those across services would replace one database transaction with a distributed saga, adding failure modes in exactly the place we need certainty. A team of 2–8 engineers also gains nothing from independent deployment. Extraction candidates and triggers are listed in doc 10 §4.

## 2. High-level system architecture

```mermaid
flowchart LR
    subgraph Clients
        WEB["Theatre Buddy Web App<br/>React + R3F<br/>(customer + /admin)"]
        SCAN["Ticket Scanner<br/>(later, PWA)"]
    end

    CDN["CDN<br/>static assets, 3D textures"]

    subgraph Backend["Backend: modular monolith (Node.js / NestJS)"]
        direction TB
        API["API process<br/>REST /api/v1 + Socket.IO"]
        WRK["Worker process<br/>DB-driven jobs + outbox relay"]
        subgraph Modules
            ID[Identity]
            CAT[Catalog & Layouts]
            SHW[Shows & Pricing]
            AV[Availability]
            GS[Group Seating]
            RES[Reservations]
            PAY[Payments]
            TIX[Ticketing]
            NOT[Notifications]
            RT[Realtime Gateway]
        end
    end

    PG[("PostgreSQL 18<br/>source of truth")]
    RD[("Redis 7 — optional<br/>added only when scaling out<br/>(shared rate limits, cache)")]
    PSP["Payment Provider<br/>Stripe / Razorpay"]
    MAIL["Email Provider<br/>Resend / SES"]
    OBS["Observability<br/>OTel → Grafana / Sentry"]

    WEB -->|HTTPS| API
    SCAN -->|HTTPS| API
    WEB <-->|WebSocket| API
    WEB --> CDN
    API --> Modules
    WRK --> Modules
    Modules --> PG
    API -.-> RD
    PAY -->|create intent / refund| PSP
    PSP -->|webhooks| API
    NOT --> MAIL
    API -.-> OBS
    WRK -.-> OBS
```

Standalone source: [diagrams/system-architecture.mmd](diagrams/system-architecture.mmd).

### Responsibilities of infrastructure pieces

| Component                  | Role                                                                                                                                        | Is it a source of truth?                             |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| PostgreSQL                 | All persistent state, seat ownership, holds, bookings, payments, outbox                                                                     | **Yes, the only one**                                |
| PostgreSQL `LISTEN/NOTIFY` | Fan-out of realtime events from the worker to every API instance                                                                            | No (transient signals)                               |
| Redis (optional, Phase 9+) | Shared rate-limit counters and read cache once several API instances run; Socket.IO Redis adapter only if NOTIFY throughput becomes a limit | No. Redis can be flushed without losing correctness. |
| CDN                        | Frontend bundles, textures, GLB props (seat models)                                                                                         | No                                                   |
| Payment provider           | Money movement                                                                                                                              | Yes for money; reconciled into our `payments` table  |

## 3. Backend module boundaries

```mermaid
flowchart TB
    subgraph Core["Core domain"]
        RES[reservations]
        AV[availability]
        GS[group-seating]
    end
    subgraph Supporting
        CAT[catalog]
        LAY[layouts]
        SHW[shows]
        PAY[payments]
        TIX[ticketing]
    end
    subgraph Generic
        ID[identity]
        NOT[notifications]
        RT[realtime]
        AUD[audit]
    end
    PLAT["platform/<br/>db, config, logger, errors,<br/>outbox, jobs, redis, health"]

    RES --> AV
    RES --> SHW
    RES --> PAY
    GS --> AV
    GS --> LAY
    AV --> LAY
    SHW --> CAT
    SHW --> LAY
    LAY --> CAT
    TIX --> RES
    PAY -. events .-> RES
    RES -. events .-> TIX
    RES -. events .-> NOT
    RES -. events .-> RT
    AV -. events .-> RT
    Core --> PLAT
    Supporting --> PLAT
    Generic --> PLAT
```

Solid arrows are synchronous calls through a module's **public facade**. Dotted arrows are **domain events** delivered through the transactional outbox.

### Module rules (enforced by `dependency-cruiser` in CI)

1. A module exposes only what its `index.ts` exports: a facade service, DTO types, event types. Repositories and entities are private.
2. No module reads or writes another module's tables directly. The exception is reservations writing `show_seats` inside its transaction. `show_seats` is _owned_ by the reservations module; availability is a read model over it.
3. No circular dependencies. Payments never calls reservations; it emits `payment.succeeded` / `payment.failed` and reservations reacts.
4. Cross-module writes that must be atomic go through one owning module (reservations) that opens the transaction and receives a `tx` handle.
5. `platform/` depends on nothing in `modules/`.

### Module catalogue

| Module          | Owns tables                                                                                   | Public facade (examples)                                                | Emits events                                            |
| --------------- | --------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------- |
| `identity`      | users, auth_identities, refresh_sessions, guest_contacts, venue_staff_roles                   | `getUser`, `assertCanManageVenue`                                       | `user.registered`                                       |
| `catalog`       | venues, halls, cities                                                                         | `getVenue`, `getHall`                                                   | `venue.updated`                                         |
| `layouts`       | hall_layouts, layout_sections, layout_rows, seats, seat_categories, layout_elements           | `getLayout(layoutId)`, `getSeatGeometry`                                | `layout.published`                                      |
| `shows`         | events, shows, show_category_prices                                                           | `getShow`, `getPriceFor(showId, categoryId)`                            | `show.scheduled`, `show.cancelled`                      |
| `availability`  | (read model over show_seats)                                                                  | `getSeatMap(showId)`, `getVersion(showId)`                              | —                                                       |
| `group-seating` | none (pure computation)                                                                       | `recommend(showId, criteria)`                                           | —                                                       |
| `reservations`  | show_seats, seat_holds, seat_hold_items, bookings, booking_seats, coupons, coupon_redemptions | `createHold`, `extendHold`, `releaseHold`, `checkout`, `confirmBooking` | `seats.changed`, `booking.confirmed`, `booking.expired` |
| `payments`      | payments, payment_attempts, payment_webhook_events, refunds                                   | `createIntent`, `refund`                                                | `payment.succeeded`, `payment.failed`                   |
| `ticketing`     | tickets, ticket_scans                                                                         | `issueTickets(bookingId)`, `verify(qr)`                                 | `tickets.issued`                                        |
| `notifications` | notification_log                                                                              | `send(template, to, data)`                                              | —                                                       |
| `realtime`      | none                                                                                          | Socket.IO gateway; subscribes to events                                 | —                                                       |
| `audit`         | audit_logs                                                                                    | `record(actor, action, entity, diff)`                                   | —                                                       |

## 4. Request lifecycle (backend)

```
HTTP request
 → requestId middleware (x-request-id, AsyncLocalStorage context)
 → helmet / CORS / rate limiter (in-memory; Redis-backed once multi-instance)
 → AuthGuard (JWT access token or guest token) → RolesGuard / VenueScopeGuard
 → ValidationPipe (Zod schema from packages/contracts)
 → Controller (thin) → Application service (use case)
       → Repository (Drizzle, inside tx when needed)
       → Outbox insert (same tx)
 → Response envelope / error filter → structured log line (pino) + OTel span
```

Controllers never contain business rules. Application services are the unit-test target. Repositories are the integration-test target against a real PostgreSQL (Testcontainers).

## 5. Real-time architecture

- **Transport:** Socket.IO over WebSocket (long-polling fallback), namespace `/live`.
- **Rooms:** `show:{showId}` (public seat status), `hold:{holdId}` (private hold countdown), `user:{userId}`.
- **Producer path:** a seat state change commits in PostgreSQL **together with** an outbox row. The outbox relay (worker) claims the event and issues `pg_notify('live_events', payload)`. **Every API instance `LISTEN`s** on that channel and emits to its local Socket.IO room. This gives multi-instance fan-out with no extra infrastructure. Payloads over the 8 KB NOTIFY limit carry only `{showId, version}` and clients fetch the delta over HTTP.
- **Ordering and gaps:** every show has a monotonically increasing `availability_version` bumped in the same transaction as the seat change. Clients apply a delta only if `delta.version === local.version + 1`; otherwise they refetch the snapshot. WebSocket delivery is therefore an optimisation, never a correctness requirement.
- **Latency target:** p95 commit → client under 500 ms. The relay uses PostgreSQL `LISTEN/NOTIFY` to wake immediately, plus a 1 s poll as a safety net.

### Real-time seat availability flow

```mermaid
sequenceDiagram
    autonumber
    participant A as User A browser
    participant B as User B browser
    participant API as API instance 1
    participant API2 as API instance 2
    participant PG as PostgreSQL
    participant W as Worker (outbox relay)
    participant R as PG NOTIFY live_events

    A->>API2: WS connect, subscribe show:42 (lastVersion=118)
    B->>API: WS connect, subscribe show:42 (lastVersion=118)
    A->>API2: POST /shows/42/holds {seatIds:[F7,F8]}
    API2->>PG: BEGIN, lock + update show_seats,<br/>version=119, insert outbox
    PG-->>API2: COMMIT ok
    API2-->>A: 201 hold {expiresAt, version:119}
    PG-->>W: NOTIFY outbox
    W->>PG: SELECT unpublished outbox FOR UPDATE SKIP LOCKED
    W->>R: pg_notify seats.changed {show 42, v119, F7,F8 HELD}
    R-->>API: LISTEN delivers
    R-->>API2: LISTEN delivers
    API-->>B: seat.status_changed v119
    API2-->>A: seat.status_changed v119 (idempotent, already applied)
    Note over B: B's v118 + 1 = 119, so apply delta. F7, F8 turn grey.
    Note over B: If B had missed v119 (e.g. reconnect),<br/>it sees v120 ≠ 119 and refetches GET /shows/42/seat-map
```

## 6. User booking journey

```mermaid
flowchart TD
    S([Open app]) --> D[Browse city → venue → movie/event]
    D --> SH[Pick show time]
    SH --> MAP[2D seat map loads<br/>snapshot + WS subscribe]
    MAP --> Q{How to pick?}
    Q -->|Manual| PICK[Tap seats]
    Q -->|Group| GRP[Enter group size + preferences]
    GRP --> REC[See ranked group suggestions]
    REC --> PICK
    PICK --> V3{Preview view?}
    V3 -->|Yes| VIEW[3D view from seat<br/>metrics + orbit]
    VIEW --> PICK
    V3 -->|No| AUTH{Signed in?}
    AUTH -->|No| GUEST[Log in or create account<br/>selection is kept]
    GUEST --> HOLD
    AUTH -->|Yes| HOLD[Reserve seats<br/>POST /holds]
    HOLD -->|409 taken| CONF[Show conflict,<br/>refresh map, suggest alternatives]
    CONF --> PICK
    HOLD -->|201| TIMER[Countdown starts]
    TIMER --> SUM[Booking summary<br/>prices, fees, coupon]
    SUM --> CHK[Checkout<br/>POST /bookings]
    CHK --> PAYP[Provider payment page / sheet]
    PAYP -->|success| WAIT[Pending screen,<br/>polls + WS]
    PAYP -->|fail / cancel| RETRY{Hold still valid?}
    RETRY -->|Yes| SUM
    RETRY -->|No| MAP
    WAIT -->|webhook confirmed| OK[Booking confirmed<br/>QR tickets + email]
    TIMER -->|expires| EXP[Hold expired → seats released]
    EXP --> MAP
```

## 7. Frontend architecture

One React SPA built with Vite. The customer site and the `/admin` area share the design system, API client, seat map and 3D scene; the admin area and the 3D viewer are lazy-loaded chunks.

| Concern      | Choice                                                                                                  |
| ------------ | ------------------------------------------------------------------------------------------------------- |
| Routing      | React Router (data routers), route-level code splitting                                                 |
| Server state | TanStack Query (cache, retries, invalidation from WS events)                                            |
| Client state | Zustand, small stores: `seatSelectionStore`, `holdStore`, `viewerStore`                                 |
| Forms        | React Hook Form + Zod resolvers (schemas from `packages/contracts`)                                     |
| Styling      | Tailwind CSS + shared design tokens in `packages/ui`                                                    |
| 2D seat map  | SVG for ≤ 1,500 seats, Canvas (renderer switch inside `features/seat-map`) above that                   |
| 3D           | React Three Fiber + drei, **lazy-loaded** chunk: never in the initial bundle                            |
| Realtime     | `socket.io-client` wrapped in a `useShowLiveUpdates(showId)` hook that patches the TanStack Query cache |

**Seat map state model (client):**

```
serverSnapshot (TanStack Query cache, versioned)
   ⊕ live deltas (WS, applied only if version is contiguous)
   ⊕ local selection (Zustand, not yet held)
   ⊕ my active hold (from POST /holds response)
 = rendered seat states
```

## 8. Cross-cutting concerns

### Error handling

- One error format everywhere (RFC 9457 `application/problem+json`, doc 04 §2), with a stable machine `code` (e.g. `SEAT_UNAVAILABLE`).
- Domain errors are typed classes (`SeatUnavailableError`) mapped to HTTP status by a single exception filter. No `throw new HttpException` inside domain code.
- Unexpected errors → 500 with `requestId` and no internals leaked. Full stack goes to logs and Sentry.

### Logging and monitoring

- **Logs:** pino JSON, with `requestId`, `userId`, `showId`, `holdId`, `bookingId` bound via AsyncLocalStorage. PII (email, phone) is redacted by pino `redact` paths.
- **Tracing:** OpenTelemetry auto-instrumentation (HTTP, pg, ioredis, Socket.IO) exported via OTLP.
- **Metrics (business):** `holds_created_total`, `hold_conflicts_total`, `holds_expired_total`, `bookings_confirmed_total`, `payment_webhook_lag_seconds`, `orphan_payments_total`, `outbox_lag_seconds`, `ws_connected_clients`.
- **Alerts:** outbox lag > 10 s, orphan payment > 0, hold sweeper not run in 2 min, 5xx rate > 1%, DB pool saturation > 80%.
- **Health:** `/health/live` (process up) and `/health/ready` (DB reachable, plus Redis once it is added).

### Configuration

- Typed config loaded once with Zod validation at boot. The process refuses to start on invalid config.
- Secrets come from the platform secret store, never from the repository. `.env.example` documents keys.

### Testability

- Pure packages (`venue-geometry`, `group-seating`) have no I/O, which makes them unit-testable and property-testable.
- Reservation concurrency has dedicated **race tests**: N parallel transactions against real PostgreSQL asserting exactly one winner (doc 07 §10).
- Payment provider is an interface with a `FakePaymentProvider` for tests and local dev.

## 9. Proposed project directory structure

A monorepo using **pnpm workspaces**, with no build orchestrator. Turborepo can be added later if CI times grow. There are **two apps** (one SPA, one backend) and **three shared packages**. Only code that runs on both frontend and backend becomes a package.

```
Theatre-Buddy/
├── apps/
│   ├── web/                              # Single React SPA (Vite): customer site + /admin area
│   │   ├── public/                       # Static images (original/licensed imagery), favicons
│   │   └── src/
│   │       ├── app/                      # Router, providers, layout shell, error boundaries, route guards
│   │       ├── design-system/            # Tokens, Tailwind preset, primitives (Button, Card, Dialog, Sheet, Badge, Skeleton, Toast)
│   │       ├── features/
│   │       │   ├── auth/                 # Login, register, profile, session refresh
│   │       │   ├── discovery/            # Theatres, movies/events, show times, search & filters
│   │       │   ├── seat-map/             # ★ 2D seat map (SVG/Canvas renderer, legend, a11y) + selection store
│   │       │   ├── group-seating/        # Group size form, suggestion list, apply suggestion
│   │       │   ├── seat-view-3d/         # ★ Lazy chunk: R3F scene, camera rig, metrics panel, fallback
│   │       │   ├── checkout/             # Hold timer, summary, coupon, payment hand-off, pending screen
│   │       │   ├── bookings/             # History, booking detail, QR tickets
│   │       │   └── admin/                # ★ Lazy chunk, role-guarded: theatres, halls, layout editor,
│   │       │                             #   shows & pricing, bookings, live monitor, users
│   │       ├── realtime/                 # Socket client, useShowLiveUpdates, reconnect logic
│   │       ├── api/                      # Typed API client built on packages/contracts + query keys
│   │       └── lib/                      # Formatting, money, time helpers (frontend only)
│   │
│   └── api/                              # Backend (NestJS). Two entry points from one codebase.
│       ├── src/
│       │   ├── main.ts                   # HTTP + WebSocket bootstrap
│       │   ├── worker.ts                 # Background jobs + outbox relay bootstrap (Phase 6)
│       │   ├── platform/                 # Cross-cutting infrastructure, no business rules
│       │   │   ├── config/               # Zod-validated environment config
│       │   │   ├── database/             # Drizzle client, transaction helper
│       │   │   ├── outbox/               # Outbox writer + relay
│       │   │   ├── jobs/                 # DB-driven job loops (advisory-lock leader, SKIP LOCKED batches)
│       │   │   ├── http/                 # Error filter (problem+json), request context, guards
│       │   │   ├── logging/              # pino setup, redaction
│       │   │   └── health/
│       │   └── modules/
│       │       ├── identity/             # Auth, users, roles, admin user management
│       │       ├── catalog/              # Cities, theatres (venues), halls
│       │       ├── layouts/              # Layout versions, seats, elements, screen; publish + validation
│       │       ├── shows/                # Movies/events, shows, prices
│       │       ├── availability/         # Seat-map read model
│       │       ├── group-seating/        # Thin adapter around packages/group-seating
│       │       ├── reservations/         # ★ Reservation engine
│       │       │   ├── reservations.module.ts
│       │       │   ├── index.ts                  # Public facade exports only
│       │       │   ├── http/                     # holds.controller.ts, bookings.controller.ts
│       │       │   ├── application/              # create-hold.ts, checkout.ts, confirm-booking.ts, expire-holds.ts
│       │       │   ├── domain/                   # booking-state-machine.ts, hold-policy.ts, pricing.ts, errors.ts
│       │       │   ├── infrastructure/           # show-seats.repo.ts, holds.repo.ts, bookings.repo.ts
│       │       │   ├── jobs/                     # hold-sweeper.job.ts
│       │       │   └── __tests__/                # unit + race tests
│       │       ├── payments/
│       │       │   └── providers/                # payment-provider.interface.ts, stripe/ (test mode), fake/
│       │       ├── ticketing/            # QR signing, verification
│       │       ├── notifications/        # Email templates + sender (Mailpit in dev)
│       │       ├── realtime/             # Socket.IO gateway, room auth, event → emit mapping
│       │       └── audit/
│       ├── database/
│       │   ├── schema/                   # Drizzle table definitions, one file per module
│       │   ├── migrations/               # Generated + hand-written SQL (constraints, triggers)
│       │   └── seeds/                    # Demo theatres, halls, layouts, shows (clearly marked demo data)
│       └── test/
│           ├── integration/              # Real PostgreSQL: a throwaway database per test file on the docker-compose server
│           ├── e2e/                      # Supertest against the booted app
│           └── load/                     # k6 scripts: hold storm on one show
│
├── packages/                             # Only code shared by frontend AND backend
│   ├── contracts/                        # Zod schemas, DTO types, error codes, WS event types
│   ├── venue-geometry/                   # ★ Coordinate system, layout → seat positions, view metrics
│   └── group-seating/                    # ★ Pure group recommendation algorithm
│
├── e2e/                                  # Playwright browser tests
├── infra/
│   └── docker/                           # docker-compose.yml (postgres, mailpit; redis from Phase 6), Dockerfiles
├── docs/                                 # Architecture docs (this folder)
├── PROJECT_PROGRESS.md                   # Phase checklist and completion reports
├── .env.example                          # Every env var documented; real values never committed
├── tsconfig.base.json
├── pnpm-workspace.yaml
└── package.json
```

### Directory responsibilities

| Directory                     | Responsibility                                                                    | Must not contain                                                                     |
| ----------------------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `apps/web/src/features/*`     | One user-facing area each: UI, hooks, and local state                             | Business rules that must also hold on the server (those live in packages or the API) |
| `apps/web/src/features/admin` | Operator tooling; loaded only for staff/admin roles                               | Customer flows; it relies on server-side RBAC, never on hiding UI                    |
| `apps/web/src/design-system`  | Tokens and primitives used by every feature                                       | Feature-specific components                                                          |
| `apps/api/src/platform`       | Technical plumbing shared by all modules                                          | Domain knowledge (no "seat", "booking")                                              |
| `apps/api/src/modules/*`      | One bounded area of the domain each                                               | Imports from another module's internals                                              |
| `apps/api/database`           | Schema as code, migrations, seeds                                                 | Runtime query logic                                                                  |
| `packages/contracts`          | The API contract: request/response schemas, error codes, socket events            | Runtime dependencies on Node or React                                                |
| `packages/venue-geometry`     | Single source of truth for coordinates and view metrics; runs in browser and Node | I/O, React, Three.js                                                                 |
| `packages/group-seating`      | Deterministic recommendation algorithm                                            | I/O; it receives a plain seat graph                                                  |
| `e2e/`                        | Cross-app browser tests                                                           | Unit tests                                                                           |
| `infra/`                      | Local and deploy infrastructure                                                   | Application code                                                                     |

**Why one SPA for customers and admins:** both need the same auth flow, API client, design system, 2D seat map (live monitor, layout editor preview) and 3D scene (layout preview). A second app would duplicate all of that. The admin area is a separate lazy chunk, so customers never download it, and every admin endpoint is protected server-side by role and venue scope. A separate admin origin can be split out later if a security review asks for it.

**File-size guideline:** a file over ~300 lines or a component over ~150 lines gets split. Each use case is its own file (`create-hold.ts`), so it is easy to find and test.

**Abstraction guideline:** CRUD-like modules (catalog, shows) use controller → service → repository with no domain layer. Only `reservations`, `payments` and `group-seating` get an explicit `domain/` folder, because their rules are complex enough to warrant it.
