# 10 — Technology Decisions

Each choice lists why it fits **this** system and the realistic alternative. Technologies from the original brief that are *not* adopted, or adopted only partly, are called out explicitly.

## 1. Selected stack

### Frontend

| Technology | Decision | Why | Alternatives |
|---|---|---|---|
| React 19 + TypeScript (strict) | ✔ Adopt | Largest ecosystem for complex interactive UIs; required by React Three Fiber; shared types with backend | Vue/Svelte: good, but R3F and the 3D ecosystem favour React |
| Vite (SPA) | ✔ Adopt: **one SPA** for customers and the `/admin` area | The booking flow is app-like (seat map, 3D, live updates) and the backend is a separate service; fast builds, simple static hosting | **Next.js** if SEO for discovery pages (movies, venues) becomes a goal. All UI lives in framework-agnostic packages, so moving `apps/web` to Next.js later is contained (ADR-011) |
| Tailwind CSS | ✔ Adopt | Consistent design tokens across two apps via a shared preset; no CSS naming debates | CSS Modules, vanilla-extract |
| React Three Fiber + drei | ✔ Adopt | See doc 05 §4 | Plain Three.js, Babylon.js |
| TanStack Query | ✔ Adopt | Server-state cache that WS deltas can patch; retries; request dedupe | RTK Query, SWR |
| Zustand | ✔ Adopt | Tiny stores shared by 2D and 3D renderers without re-render storms | Redux Toolkit (heavier), Jotai |
| React Router | ✔ Adopt | Data routers, lazy routes for 3D and admin features | TanStack Router |
| React Hook Form + Zod | ✔ Adopt | Same Zod schemas as backend validation | Formik |
| socket.io-client | ✔ Adopt | Matches server choice; reconnection built in | Native WebSocket + custom reconnect |

### Backend

| Technology | Decision | Why | Alternatives |
|---|---|---|---|
| Node.js 24 LTS (or newer LTS) + TypeScript | ✔ Adopt | One language across the stack; shared contracts and geometry code run on both sides; strong I/O concurrency for many WebSocket connections | Go or Kotlin would be fine for the backend but lose the shared `venue-geometry` / `group-seating` packages |
| **NestJS** (over Express) | ✔ Adopt | Modules, dependency injection, guards, interceptors and WebSocket gateways map directly onto the modular-monolith design and enforce structure in a growing team | **Express:** minimal, but every structural convention (DI, guards, module boundaries) would be hand-built. **Fastify/Hono:** faster raw throughput, which is not our bottleneck (the DB is). Nest can run on the Fastify adapter later if needed |
| Drizzle ORM | ✔ Adopt | SQL-first, typed, transparent queries; easy raw SQL for `FOR UPDATE … SKIP LOCKED`, CTEs, partial indexes; no runtime engine | **Prisma:** great DX but weak for row-locking queries and advanced constraints. **Kysely:** excellent query builder, no schema/migration story built in. **TypeORM:** not recommended (decorator magic, inconsistent behaviour) |
| Zod | ✔ Adopt | One schema → validation, TS types, OpenAPI (`zod-to-openapi`) | class-validator (Nest default, but duplicates types) |
| Database-driven job loops (no queue library) | ✔ Adopt | The jobs here (hold sweeper, booking expiry, outbox relay, reconciliation, invariant checker) are periodic batch queries using `SKIP LOCKED`; a leader advisory lock keeps one runner. Retries are just the next tick. No new infrastructure | **pg-boss** if we need delayed one-off jobs with retries (Postgres-backed, still no Redis). **BullMQ** only if Redis is added anyway |
| Socket.IO, fanned out with PostgreSQL `LISTEN/NOTIFY` | ✔ Adopt | Rooms, reconnection and fallbacks built in. Each API instance LISTENs for worker events, so multi-instance fan-out needs no Redis | Raw `ws` (more code); Socket.IO Redis adapter or a managed service (Ably, Pusher) if fan-out volume grows (R8) |
| pino | ✔ Adopt | Fast structured JSON logs, redaction | winston |
| OpenTelemetry | ✔ Adopt | Vendor-neutral tracing and metrics | Vendor agents |
| `jose` + `argon2` | ✔ Adopt | Standards-based JWT (EdDSA) and password hashing | Passport.js strategies (adds indirection) |

### Data

| Technology | Decision | Why | Alternatives |
|---|---|---|---|
| **PostgreSQL 17** (16+ required) | ✔ Adopt, single source of truth | ACID transactions, row-level locking with `SKIP LOCKED`, partial unique indexes, exclusion constraints (`btree_gist`), `LISTEN/NOTIFY`, JSONB: every concurrency mechanism this system relies on is built in | MySQL 8 (has `SKIP LOCKED`, lacks partial indexes and exclusion constraints). MongoDB: rejected, because multi-document seat transactions are exactly where it is weakest |
| **Redis 7** | ⏸ **Deferred**, optional | Not needed for correctness, jobs or fan-out. Added in Phase 9 only if multiple API instances need shared rate-limit counters or a shared cache. Never used for seat locks (ADR-002) | Postgres-backed rate limiting; platform/WAF rate limits |

### Other

| Need | Choice | Notes |
|---|---|---|
| QR codes | `qrcode` (SVG/PNG generation) + Ed25519 signed payload | Scanner side: `@zxing/browser` in a PWA later |
| PDF tickets | `@react-pdf/renderer` (or `pdf-lib`) | Generated in the worker, cached in object storage |
| Email | React Email templates + provider adapter (Resend or Amazon SES) | `notification_log` ensures one send per template per booking |
| Payments | Provider interface; Razorpay (India) or Stripe (global) adapter; FAKE provider for dev/test | Doc 07 §7.1 |
| Object storage | S3-compatible (AWS S3 / Cloudflare R2) | Ticket PDFs, posters, 3D textures |
| Testing | Vitest (unit), Testcontainers (integration), Supertest (API e2e), Playwright (browser e2e + screenshots), fast-check (property), k6 (load), axe (a11y) | |
| Monorepo | pnpm workspaces (`pnpm -r` scripts) | Turborepo only if CI times grow; two apps and three packages do not need it |
| CI/CD | GitHub Actions | Lint, typecheck, test, build, migration check, bundle budget, deploy |

## 2. Hosting and deployment

| Component | Recommended | Requirements that drive the choice |
|---|---|---|
| `web`, `admin` static bundles | Any CDN-backed static host (Vercel, Cloudflare Pages, Netlify, S3 + CloudFront) | Immutable hashed assets, SPA fallback routing |
| `api` (HTTP + WebSocket) | Containers on a managed platform: Render, Fly.io, Railway, or AWS ECS Fargate / Google Cloud Run (with session affinity for WS) | Long-lived WebSocket connections, sticky sessions or WS-only transport, graceful shutdown |
| `worker` | Same image, different command, always-on (≥ 1 instance) | Long-running loops (`LISTEN/NOTIFY`, job loops) do not fit request-scoped serverless functions |
| PostgreSQL | Managed with PITR backups and HA: AWS RDS/Aurora, Google Cloud SQL, Neon, Supabase, Crunchy Bridge | Needs **session-mode connections** for `LISTEN/NOTIFY` (worker) and transaction-mode pooling (PgBouncer) for the API |
| Redis (only if added) | Managed: Upstash, ElastiCache, Redis Cloud | Rate limits and cache; persistence optional |
| Observability | Grafana Cloud (OTLP) + Sentry | |

**Start simple:** one region, 2 API instances, 1 worker, managed Postgres with a standby. That serves the year-1 targets in doc 01 (A7) with headroom.

## 3. Architecture Decision Records (summary)

| ADR | Decision | Status |
|---|---|---|
| ADR-001 | Modular monolith with `api` and `worker` processes from one codebase | Accepted |
| ADR-002 | PostgreSQL is the only authority for seat ownership; Redis is never used for seat locks | Accepted |
| ADR-003 | Materialised per-show inventory (`show_seats`) with row locks, instead of deriving availability from bookings + lock tables | Accepted |
| ADR-004 | `READ COMMITTED` + ordered `SELECT … FOR UPDATE` + conditional updates; `SERIALIZABLE` not used for hold paths | Accepted |
| ADR-005 | Transactional outbox + `LISTEN/NOTIFY` relay for realtime and async side effects | Accepted |
| ADR-006 | Procedural 3D scenes with React Three Fiber, generated from the same metre-based layout data as the 2D map | Accepted |
| ADR-007 | `show_seats` retention (delete 7 days after show); range partitioning by show date if volume grows 10× | Accepted / deferred |
| ADR-008 | Contiguous per-show `availability_version` for realtime gap detection; escape hatch to global sequence + per-seat versions + waiting room for extreme on-sales | Accepted / escape hatch documented |
| ADR-009 | Payment provider interface, durable webhook inbox, reconciliation job; client redirects never confirm bookings | Accepted |
| ADR-010 | Admins are users with roles (`venue_staff_roles`), not a separate `admins` table | Accepted |
| ADR-011 | Vite SPA for customer app in v1; Next.js migration path if SEO becomes a requirement | Accepted, revisit at Phase 9 |
| ADR-012 | Drizzle ORM with hand-written SQL migrations for advanced constraints | Accepted |
| ADR-013 | One SPA for customers and admins (admin as a lazy, role-guarded area), instead of two apps | Accepted |
| ADR-014 | No Redis until needed: DB-driven jobs, `LISTEN/NOTIFY` realtime fan-out, in-memory rate limits for a single instance | Accepted |
| ADR-015 | Stripe in test mode for Phase 7 (plus FAKE provider for automated tests); Razorpay adapter if launching in India | Proposed: awaiting confirmation |

Full ADRs live in `docs/adr/NNN-title.md` (Context, Decision, Consequences) once implementation begins.

## 4. When to split the monolith

Not now. Extract a module into a service only when a trigger below is measured, not predicted:

| Candidate | Trigger |
|---|---|
| Realtime gateway | WebSocket connections exceed what API instances handle comfortably (≈ 50k concurrent), or WS deploys need to be decoupled from API deploys |
| Notifications | Adding SMS/push/WhatsApp channels with their own scaling and retry profile |
| Ticket scanning | Offline-first scanner app with its own sync protocol |
| Search / discovery | Full-text and geo search needs that outgrow PostgreSQL (then add OpenSearch as a read model) |

The reservation, payment and booking core **stays together** because it needs single-database transactions.

## 5. Technologies from the brief: verdict

| Brief item | Verdict |
|---|---|
| React, TypeScript, Tailwind | Adopted |
| Three.js / React Three Fiber | Adopted (R3F on Three.js) |
| Node.js, TypeScript | Adopted |
| Express.js **or** NestJS | **NestJS** (Express is used underneath as its HTTP adapter) |
| PostgreSQL | Adopted as the single source of truth |
| WebSockets / Socket.IO | Socket.IO adopted, for notifications only; never for mutations |
| Redis "if necessary" | **Not necessary initially.** Jobs and fan-out run on PostgreSQL; Redis is an optional Phase 9 addition, and **never** used for seat locking |
| QR, payment abstraction, auth, deployment | Covered above |
