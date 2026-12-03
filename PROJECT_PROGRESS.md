# Theatre Buddy: Project Progress

_Find your seat. Feel your view. Enjoy the show._

Legend: `[x]` done and verified · `[ ]` pending · `[!]` blocked (reason given)

| Phase                                   | Status                             |
| --------------------------------------- | ---------------------------------- |
| 0. Repository inspection and planning   | ✅ Complete, approved              |
| 1. Project foundation                   | ✅ Complete, approved              |
| 2. Authentication and theatre discovery | ✅ Complete, approved              |
| 3. 2D seat selection                    | ✅ Complete, approved              |
| 4. Intelligent group seating            | ✅ Complete, **awaiting approval** |
| 5. 3D theatre experience                | ✅ Complete, awaiting approval     |
| 6. Real-time reservation engine         | ✅ Complete, awaiting approval     |
| 7. Payment and tickets                  | ✅ Complete, awaiting approval     |
| 8. Admin dashboard                      | Pending                            |
| 9. Testing and deployment               | Pending                            |

---

## Phase 0: Repository inspection and planning

- [x] Inspect repository (git repo on `main`, no commits, no application code; only architecture docs from the earlier session)
- [x] Inspect local toolchain (Node 24.21, npm 11.19, Docker 29.9 installed, Homebrew, git 2.50; no local PostgreSQL/Redis; pnpm not installed)
- [x] Architecture: modular monolith, module boundaries, realtime design (docs 02, 07)
- [x] Database entities, constraints, indexes, ER diagram (doc 03, `docs/diagrams/er-diagram.mmd`)
- [x] API contracts: REST + WebSocket (doc 04)
- [x] 3D architecture: coordinate system, camera, metrics, controls, fallbacks (doc 05)
- [x] Group seating algorithm with complexity analysis (doc 06)
- [x] Security, edge cases, risk register (doc 08)
- [x] Roadmap in the required phase order (doc 09)
- [x] Technology decisions and ADRs (doc 10)
- [x] Design system: palette (contrast-checked), typography, seat visual language, layouts, motion, copy (doc 11)
- [x] Owner approval of Phase 0 (defaults accepted for D1–D5)

## Phase 1: Project foundation

- [x] Start Docker Desktop; PostgreSQL 18.7 and Mailpit running via Docker Compose
- [x] pnpm 12.26 via Corepack; workspace with `apps/web`, `apps/api`, `packages/contracts`
- [x] TypeScript 6.0 strict (ESM, NodeNext), ESLint 10 with type-aware rules, Prettier
- [x] `.env.example` and Zod-validated config (startup fails fast with every invalid variable listed)
- [x] Drizzle ORM, three migrations (extensions/functions, Phase 1 tables, triggers), `db:migrate` / `db:generate`
- [x] NestJS API: `main.ts`, pino logging (request IDs, redaction), problem+json error filter, Zod validation pipe, `/health/live` and `/health/ready`, helmet, CORS
- [x] Vite + React 19 + Tailwind 4 app shell with design tokens, router, TanStack Query, error boundary, typed API client, home page, status page, 404 page
- [x] Shared contracts: error catalog, problem+json, money, pagination, health schemas
- [x] Tests: 39 unit/component + 14 integration, all passing; lint, typecheck, format and build clean
- [x] Visual check of home (desktop and 390 px mobile) and status pages in Chrome
- [x] Phase 1 completion report
- Deferred, not placeholders: `worker.ts` (Phase 6, first job), seed runner (Phase 2, first seed data), `venue-geometry` (Phase 3), `group-seating` (Phase 4)

## Phase 2: Authentication and theatre discovery

- [x] Auth API: register, login, logout, refresh rotation with reuse detection (20 s race grace), argon2id, lockout, rate limits, CSRF header, global auth and role guards
- [x] Profile: `GET/PATCH /me`
- [x] Catalog admin APIs: cities, theatres, halls, seat categories, staff roles (venue-scoped), movies, shows, prices, open sales, cancel; audit log for every write
- [x] Hall-overlap exclusion constraint (concurrent scheduling tested)
- [x] Discovery APIs: cities, theatres (search, amenity/city/movie/date filters), theatre detail and show times, movies (filters, search), movie detail and show times, show detail, quick search
- [x] Seed runner with demo data (4 theatres, 8 halls, 6 fictional movies, original poster artwork, 7 days of show times); idempotent
- [x] Catalog replaced with real Bengaluru data (2026-12-04): 10 cinemas (OpenStreetMap Overpass) and 13 films (research + TMDB), committed snapshot via `pnpm catalog:import`; 20 screens with layouts built from research; generated schedules and price rules; `pnpm db:reset --yes`; see docs/12
- [x] Web: header (navigation, search, city picker, account), home with "Now showing", movies, movie detail, theatres, theatre detail, show page, search results, sign in, create account, account page
- [x] Tests: 25 contract, 37 API unit, 62 API integration, 42 web; lint, typecheck, format and build clean
- [x] End-to-end check through the Vite proxy and visual review at desktop and 390 px
- [x] Phase 2 completion report
- Not built (by design): guest checkout (D3), password reset (needs email delivery), admin read endpoints and admin UI (Phase 8)

## Phase 3: 2D seat selection

- [x] `packages/venue-geometry`: coordinate system, seat generation (straight and curved rows, aisles, stagger, rake, wheelchair spaces), validation (bounds, exact overlap, screen distance, ceiling, labels), view metrics and view score
- [x] Layout tables, versioning, publish flow, immutability triggers; `show_seats` per show; `shows.layout_id`
- [x] Admin APIs: create layout from a spec, publish, preview; open-sales now requires a layout and creates seat inventory
- [x] Public APIs: `GET /layouts/{id}` (immutable caching), `GET /shows/{id}/seat-map`
- [x] Seeds: realistic layouts for all 8 demo halls (IMAX curved, recliner hall, balcony theatre, pillar hall), house seats blocked
- [x] Web seat map: to-scale SVG in metres, category colours, five seat states distinguished by shape, legend, zoom (buttons, ctrl+wheel, pinch), drag to pan, keyboard navigation, screen-reader labels, selection rules (limit 10, unavailable seats, "together" detection across aisles), price summary, seat details with view score, refresh every 15 s and on tab focus, notice when a selected seat is taken
- [x] Tests: 23 geometry (including property tests and a 3,000-seat performance guard), 47 API unit, 75 API integration, 66 web; visual review on real data at desktop and mobile widths
- [x] Phase 3 completion report

## Phase 4: Intelligent group seating

- [x] `packages/group-seating`: contiguous windows (prefix sums, monotonic deque, top-N heap), two-block splits (stacked or across an aisle), nearest-cluster fallback, preference-weighted scoring, orphan-seat penalty, de-duplication, diversity, reasons
- [x] Hard constraints: category, maximum price, wheelchair spaces (exact count; reserved otherwise)
- [x] `POST /shows/{id}/group-recommendations` on live seat states
- [x] Web group finder: size stepper (1–10), preference chips, ranked suggestions, hover highlight on the map, one-click choose, taken-seat handling, empty, fallback and stale states
- [x] Tests: 22 algorithm (including 1,000-run property tests and a 3,000-seat performance guard), 6 API integration, 7 web; checked on real seeded halls
- [x] Phase 4 completion report

## Phase 5: 3D theatre experience

- [x] React Three Fiber scene generated from the layout (hall, risers, screen, seats, elements, lighting)
- [x] Orbit and seat-view cameras, transitions, reset, fullscreen, previous/next seat
- [x] View metrics panel; 2D ↔ 3D selection sync; `?view=` deep link
- [x] Quality tiers, loading states and WebGL fallback
- [x] Tests: 44 new web tests (scene builders, cameras, metrics, fallback, viewer flows); 3D chunk 258 KB gzip; headless Chrome screenshots of canonical seats
- [x] Phase 5 completion report

## Phase 6: Real-time reservation engine

- [x] `seat_holds` and `seat_hold_items` (one live hold per owner per show, `(owner_key, idempotency_key)` unique), `show_seats.hold_id` foreign key, invariant-checker SQL function (migrations `0007`, `0008`)
- [x] Create, replace, extend (once, 20-minute cap) and release holds; all-or-nothing; ordered `FOR UPDATE` locking; `lock_timeout` 2 s; expiry as a predicate with takeover of lapsed holds; version bump last; outbox row in the same transaction
- [x] Idempotency keys on create (stored and replayed; `IDEMPOTENCY_IN_PROGRESS`, `IDEMPOTENCY_KEY_REUSED`); 10-seat limit; `SHOW_NOT_ON_SALE`; hold TTL from the show or theatre; per-customer rate limit
- [x] Worker process: advisory-lock leader election, hold sweeper (`SKIP LOCKED`), outbox relay (`LISTEN outbox` + 1 s poll → `pg_notify('live_events')`, 8 KB fallback), invariant checker (logged and exposed), outbox retention, graceful shutdown
- [x] Socket.IO gateway on `/live`: `show:{id}` rooms with versioned deltas and resync, private `hold:{id}` rooms (owner-only), `hold:expiring` / `hold:expired`; every API instance `LISTEN`s on `live_events`
- [x] Web: live seat-map updates (contiguous deltas patched in place, gaps refetch, polling only while disconnected, "Live updates paused"), "Reserve seats" with a sign-in redirect that keeps the selection, idempotent retries, countdown on server time, one-time extension, "Change seats", expiry, conflict handling, your own seats shown as reserved for you
- [x] Phase 7 facade: `lockHoldForCheckout`, `moveHoldToCheckout`, `convertHoldToBooking`, `releaseHoldForBooking`
- [x] Tests: race tests on real PostgreSQL, realtime end to end, worker, web; invariant checker after every integration test file; manual two-client check through the Vite proxy
- [x] Phase 6 completion report
- Not built (by design): checkout, bookings and payment (Phase 7); the Playwright two-browser test (Playwright is set up in Phase 9); `show:status_changed` events

## Phase 7a: payments and tickets core (no database)

- [x] Contracts: quote, create booking, booking detail, cancel, payment intent (`clientAction`), payment status, ticket list, ticket verify; error codes `PRICE_CHANGED`, `COUPON_INVALID`, `CANCELLATION_WINDOW_CLOSED`, `PAYMENT_PROVIDER_ERROR`, `WEBHOOK_SIGNATURE_INVALID`
- [x] Pure pricing: subtotal, coupons (percent with cap, flat, minimum order, theatre and movie scope, validity window, usage limits), convenience fee, tax, half-up rounding, per-seat discount shares
- [x] Booking state machine (docs/07 §3.3) with every allowed and forbidden transition tested
- [x] Payment provider interface, FAKE provider (signed webhooks, outcomes, duplicates, out-of-order), Stripe adapter (mocked HTTP and Stripe's webhook test helpers)
- [x] Ticket signer (Ed25519, `kid`, rotation) and QR rendering; `pnpm auth:keygen` prints a ticket key
- [x] Booking confirmation email (escaped, CID QR images) and SMTP sender, tested end to end through Mailpit
- [x] Config: `PAYMENT_PROVIDER`, `STRIPE_*`, `TICKET_*`, `SMTP_URL`, `EMAIL_FROM`

## Phase 7b: checkout, payments, webhooks and tickets

- [x] Migrations `0009`–`0010`: `bookings`, `booking_seats` (partial unique index `booking_seats_one_active`), `coupons`, `coupon_redemptions`, `payments`, `payment_webhook_events` (unique per provider event), `refunds`, `tickets`, `ticket_scans`, `notification_log`; `show_seats.booking_id → bookings`; booking rules added to the invariant checker
- [x] `POST /bookings/quote` and `POST /bookings` (checkout transaction, `PRICE_CHANGED`, coupon locking and usage limits, booking reference generator, zero-total bookings confirmed directly); `GET /bookings/{id}`; `GET /me/bookings`; `POST /bookings/{id}/cancel` with the cancellation policy
- [x] `POST /bookings/{id}/payments`, `GET …/payments/latest`, `POST …/payments/confirm-return`
- [x] `POST /payments/webhooks/{provider}` with the raw body, durable inbox, worker processing (§7.3), late payments, duplicate-charge refunds, idempotent under duplicate and out-of-order events
- [x] Booking expiry with provider reconciliation (§8.2), the 5-minute reconciliation job and refund retries
- [x] Ticket issuing on confirmation, `GET /bookings/{id}/tickets`, `GET /tickets/{id}/qr.svg`, `POST /tickets/verify` (first scan wins)
- [ ] Tickets PDF (optional; not built: the email and the confirmation page carry the QR codes)
- [x] Confirmation email job (queued once per booking, sent by the worker through `EMAIL_SENDER`)
- [x] Web: "Continue to payment", checkout summary, FAKE payment page (Stripe Payment Element when configured), pending page, confirmation page with QR codes, My bookings
- [x] `docs/04 §8` price example corrected (tax on subtotal − discount + fee: total 191,750)
- [x] Tests, manual end-to-end run, Phase 7 completion report
- [!] End-to-end run in Stripe test mode: blocked, no Stripe keys (the adapter is tested only against the SDK with a mocked HTTP layer)

## Phase 8: Admin dashboard

Built in three parallel parts on top of a shared admin shell (lazy `/admin/*` bundle, admin-only for platform admins and staff, one routes file per section).

- [x] Admin shell: lazy bundle, access rules, navigation, header link, access tests
- [x] 8A Venues: overview (today's shows, occupancy, sales), theatres and halls, layout editor with 2D/3D preview, validation and publishing
- [x] 8B Operations: shows (schedule with recurrence, pricing grid, open/close sales, cancel with mass refund), bookings (search, detail, refund), live seat monitor and seat blocking, FAKE payments stored in the database
- [x] 8C People and control: users (search, role, suspend), audit log viewer, coupons

- [x] Authorization matrix for every admin endpoint; audit completeness; Phase 8 completion report

## UI redesign (owner request, 2026-12-04)

BookMyShow-style structure and flow with the tovmach.com colour theme (structure and palette only; no branding copied). Brief: [docs/13-redesign.md](docs/13-redesign.md). Built in four parallel parts and merged:

- [x] R1 foundation: tokens (bone lobby, black stage, signal orange), Archivo/Hanken/JetBrains Mono, design-system components (Sheet, Rail, IconButton, Icon, Tag, ChipLink), ink top bar, footer, home (banner carousel, poster rail with language chips, cinemas row), admin readability
- [x] R2 discovery: film page hero with Book tickets, format chooser, show times at `/movies/:slug/shows` (date strip, filters, cinema rows of availability-coloured time chips), cinemas, search; show times now report seats available
- [x] R3 booking: "How many seats?" sheet, seat layout on the black stage with price-class headings and the screen at the bottom, 3D view inside the stage, fixed Pay bar, checkout, ticket stubs, My bookings
- [x] R4 3D: upholstered seats and recliners, dark cinema room with step lights and sconces, the film's poster on the screen, audience silhouettes, aspect-aware framing (portrait fixed), touch and keyboard, stage-native controls and metrics
- [x] Merge fixes: one seat colour rule for 2D and 3D (`seat-map/seat-tones.ts`), poster and title passed to the viewer, viewer no longer slides over the sticky top bar, zero tax line hidden with a "prices include GST" note

## Phase 9

Tasks and test plans are listed in [docs/09-development-roadmap.md](docs/09-development-roadmap.md).

## Open decisions (owner input needed)

| #   | Decision                                            | Default if no answer                                                            |
| --- | --------------------------------------------------- | ------------------------------------------------------------------------------- |
| D1  | Payment provider for test mode                      | Stripe test mode + built-in FAKE provider (ADR-015)                             |
| D2  | Launch currency / region (prices, tax display)      | INR, India, with Stripe in test mode (adapter can switch to Razorpay later)     |
| D3  | Guest checkout (book without an account)            | **Off in v1** (the brief asks for login); the schema supports enabling it later |
| D4  | Single operator vs. platform for many cinema chains | Single operator                                                                 |
| D5  | SEO for public theatre/movie pages                  | Not required in v1 (Vite SPA)                                                   |

Decided by the owner (2026-12-04): ticket prices are **GST-inclusive** (as Indian booking sites show them); the booking fee is ₹30 + 18 % GST = ₹35.40; no separate tax line is added at checkout.

---

## Completion reports

### Phase 0 report (2026-12-03)

1. **What was implemented?** Architecture and planning only; no application functionality, as instructed. The architecture docs from the earlier session were reconciled with the Theatre Buddy brief.
2. **Files created:** `docs/11-design-system.md`, `PROJECT_PROGRESS.md`. Created in the earlier planning session and still uncommitted: `README.md`, `docs/01`–`10`, `docs/diagrams/*.mmd`.
3. **Files modified:** `README.md`, `docs/01-project-overview.md` (identity, terminology, toolchain, assumptions A3/A13/A14), `docs/02-system-architecture.md` (single SPA, PostgreSQL-based fan-out, new directory structure), `docs/03-database-design.md` (search vectors, amenities, `pg_trgm`), `docs/04-api-specification.md` (search/filter endpoints, admin user management), `docs/05-3d-visualization-architecture.md` (reset camera, fullscreen, seat stepping, loading states, paths), `docs/07-seat-reservation-engine.md` (DB-driven jobs instead of BullMQ), `docs/09-development-roadmap.md` (rewritten for the required phase order 0–9), `docs/10-technology-decisions.md` (Redis deferred, no Turborepo, ADR-013 to ADR-015), `docs/diagrams/system-architecture.mmd`.
4. **How does it work?** See doc 02 (architecture), doc 07 (reservation correctness) and doc 05 (3D). Key decisions: modular monolith; PostgreSQL is the only authority for seat ownership; one SPA with a lazy admin area; Redis deferred until it is actually needed.
5. **Dependencies introduced:** none installed. The planned stack and the reasons for each choice are in doc 10.
6. **Database changes:** none applied. The schema is designed in doc 03.
7. **Tests performed:** document consistency checks (no stale paths or technology references; phase order matches the brief); WCAG contrast ratios computed for every palette pair in doc 11 (two colours corrected as a result). Mermaid diagrams were reviewed by hand; automated rendering was not run because downloading the Mermaid CLI was blocked in this environment.
8. **Did all tests pass?** Yes for the checks that ran. Diagram rendering is unverified.
9. **Known issues:** Docker daemon not running (blocks Phase 1 database setup); open decisions D1–D5; nothing committed to git yet.
10. **Next phase:** Phase 1, project foundation, after approval.

### Phase 1 report (2026-12-03)

1. **What was implemented?** The working foundation:
   - a pnpm monorepo (web app, API, shared contracts);
   - PostgreSQL 18 in Docker, with versioned migrations;
   - a NestJS API with validated config, structured logging with request IDs and redaction, one problem+json error format, security headers, and liveness and readiness health checks;
   - a React app shell in the Theatre Buddy design system, with home, service-status and 404 pages, a route error boundary, and a typed API client that validates every response against the shared contract.
2. **Files created:**
   - Root: `package.json`, `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `tsconfig.base.json`, `eslint.config.js`, `.prettierrc.json`, `.prettierignore`, `.editorconfig`, `.gitignore`, `.nvmrc`, `.env.example`, `infra/docker/docker-compose.yml`.
   - `packages/contracts`: `src/{errors,problem,money,pagination,health,index}.ts`, a test, and configs.
   - `apps/api`:
     - `src/main.ts`, `src/app.module.ts`;
     - `src/platform/config/*`, `logging/*`, `http/*`, `database/*`, `health/*`;
     - `database/schema/{columns,identity,platform,index}.ts`, `database/migrate.ts`, `database/migrations/0000–0002`;
     - `test/helpers/test-database.ts`, `test/integration/{migrations,http}.int.test.ts`;
     - configs.
   - `apps/web`:
     - `index.html`, `public/favicon.svg`;
     - `src/main.tsx`, `src/app/*`, `src/api/*`;
     - `src/design-system/{theme.css,Button,Skeleton,InlineAlert,SeatGlyph,Wordmark}`;
     - `src/features/{home,status}/*`;
     - `src/test/*`;
     - configs.
3. **Files modified:**
   - `README.md`: setup instructions and repository layout.
   - `docs/02`, `03`, `09`, `10` and `diagrams/system-architecture.mmd`: PostgreSQL 18, TypeScript 6.0, Phase 1 version decisions, deferred worker.
   - All docs were reformatted by Prettier (formatting only).
4. **How does it work?**
   - **Configuration:** `loadConfig` validates `process.env` with Zod and refuses to start on invalid config.
   - **Errors:** every error leaving a controller passes through `ProblemDetailsFilter`, built on `toProblem`, a pure and unit-tested function. Expected errors (`DomainError`, Zod, HTTP) map to stable codes from `packages/contracts`. Unexpected errors become a generic 500, logged with a stack trace and a request ID, without leaking internals.
   - **Readiness:** `/health/ready` runs `SELECT 1` with a 2-second timeout and returns 503 if the database is down.
   - **Web:** the app reaches the API through the Vite proxy (same origin). It resolves workspace packages to their TypeScript source through a custom export condition, so contract changes reload instantly.
5. **Dependencies introduced** (each with a reason in docs/10):
   - **API:** NestJS 12, nestjs-pino, pino and pino-http, Drizzle ORM 0.45, pg, Zod 4, helmet, reflect-metadata, rxjs.
   - **Web:** React 19, React Router 8, TanStack Query 5, Tailwind 4, Fontsource fonts.
   - **Development:** TypeScript 6.0.3, Vite 8, Vitest 5, ESLint 10 and typescript-eslint, Prettier, drizzle-kit, SWC (decorator metadata in tests), supertest, jsdom, Testing Library, concurrently, pino-pretty.
6. **Database changes:**
   - Extensions: `citext`, `btree_gist`, `pgcrypto`, `pg_trgm`.
   - Functions: `set_updated_at()` and `notify_outbox()`.
   - Tables: `users` (UUIDv7 primary key, case-insensitive unique email, E.164 phone check), `outbox_events` (partial index plus a NOTIFY trigger), `audit_logs`, `idempotency_keys`.
   - Migrations apply in order, and a second run is a no-op.
7. **Tests performed:**
   - **Contracts (9):** error catalog, problem schema, money, pagination.
   - **API unit (17):** config validation, error mapping (including no leak of 5xx details), validation pipe, request-ID handling, log redaction.
   - **Web (13):** API client error handling; the home, 404 and status pages, including loading, healthy, degraded and unreachable states.
   - **API integration (14), against real PostgreSQL:** migrations, idempotency, UUIDv7, case-insensitive email uniqueness, CHECK constraints, the `updated_at` trigger, NOTIFY only on commit, the full HTTP pipeline (health, 404 problem+json, malformed JSON, request-ID echo, security headers), and 503 readiness with the database down.
   - **Manual checks:**
     - `pnpm dev` end to end;
     - `curl` through the proxy;
     - production build;
     - screenshots at 1440 px and 390 px.
8. **Did all tests pass?** Yes: 53 automated tests, plus lint, typecheck, format check and build, all clean. Verification found and fixed four issues:
   - Body-parser errors had no request ID.
   - The font CSS import path broke the production build.
   - The screen-glow illustration showed a hard rectangular edge.
   - A test file had a type error, newly visible once tests were typechecked.
9. **Known issues:**
   - `corepack enable pnpm` was not run globally; commands were run as `corepack pnpm`.
   - The Mermaid diagrams are still checked by eye only.
   - The worker process, seed runner and two shared packages are deferred to the phases that give them real content.
10. **Next phase:** Phase 2, authentication and theatre discovery, after approval.

### Phase 2 report (2026-12-03)

1. **What was implemented?** Users can create accounts, sign in and out, edit their profile, and browse real theatres, movies and show times from PostgreSQL: by city and date, with search (including typos and Hindi text), amenity filters and per-show prices. Admins and theatre managers have complete, audited APIs to set up cities, theatres, halls, seat categories, movies, shows and prices and to open sales. Their user interface is Phase 8.
2. **Files created:**
   - **Contracts:** `packages/contracts/src/{auth,catalog,admin-catalog}.ts` and a test.
   - **API, schema and data:** `apps/api/database/schema/catalog.ts`, migrations `0003`–`0004`, `database/seed.ts`, `database/seeds/demo-data.ts`, `scripts/generate-jwt-key.mjs`.
   - **API, platform:** `src/platform/auth/*` (token service, guards, rate limiter, decorators), `src/platform/database/pg-errors.ts`, `src/platform/http/uuid-param.pipe.ts`.
   - **API, modules:** `src/modules/{identity,catalog,shows,discovery,audit}/*`.
   - **API tests:** `test/helpers/{app,catalog-fixtures}.ts`, `test/integration/{auth,catalog-admin,discovery,seed}.int.test.ts`, unit specs.
   - **Web:** `src/auth/*` (session, sign-in, registration, account, route guard), `src/api/{auth,catalog}.ts`, `src/features/discovery/*` (six pages and their components), `src/app/SiteHeader.tsx`, `src/design-system/{TextField,Chip,States}.tsx`, `src/lib/format.ts`, test helpers and fixtures, and `public/posters/*.svg` (6 original artworks).
3. **Files modified:**
   - **API:** `app.module.ts`, config schema and loader, `configure-http.ts`, `health.controller.ts`, `database/schema/{identity,columns,index}.ts`, `database.ts`.
   - **Web:** `api/client.ts`, `RootLayout.tsx`, `routes.tsx`, `main.tsx`, `HomePage.tsx`, test setup.
   - **Root:** `eslint.config.js`, `.env.example`, `package.json`, `README.md`.
   - **Docs:** `docs/03`, `04` and `08` (implementation notes).
4. **How does it work?**
   - **Access tokens:** short-lived, EdDSA-signed tokens held only in browser memory.
   - **Refresh tokens:** rotating, stored only as hashes, delivered in an HttpOnly, SameSite=Strict cookie scoped to the auth endpoints.
   - **Expired tokens:** the web client refreshes transparently and retries the request, with one shared refresh in flight at a time.
   - **Authorization:** global guards make every route private unless marked public. Venue staff can manage only their own theatres.
   - **Integrity:** the database enforces it; exclusion and unique constraints become clear field-level errors.
   - **Dates:** discovery computes calendar dates in each theatre's time zone, and the browser shows times in that zone.
   - **Demo data:** generated relative to "now" and safe to re-run.
5. **Dependencies introduced:**
   - **`@node-rs/argon2`:** argon2id hashing, shipped as prebuilt binaries with no install scripts.
   - **`jose`:** standards-based JWT handling.
   - **`zod`:** now also a direct web dependency.
6. **Database changes:**
   - Two migrations adding 8 tables, user lockout columns, enums, and generated search columns with GIN and trigram indexes.
   - The `show_hall_occupancy` function, the `shows_no_overlap` exclusion constraint, and `updated_at` triggers.
7. **Tests performed:**
   - **Automated, 166 in total:**
     - Contracts (25): password policy, schemas, dates, slugs.
     - API unit (37): tokens (tampering, the "none" algorithm, wrong key), rate limiter, search sanitising, cursors, local dates.
     - API integration (62), all against real PostgreSQL: registration, login, lockout, suspension, rotation, reuse detection, the two-tab race, logout, CSRF, rate limiting, the authorization matrix including manager scope, uniqueness errors, overlap including a concurrent race, sales rules, audit atomicity, every discovery filter, the local-midnight date boundary, hiding of drafts, search typos, pagination, seed idempotency.
     - Web (42): session refresh and retry, open-redirect guard, forms (client and server errors), protected route, every discovery page (loading, empty, error, data), date and city in the URL and storage, time-zone formatting.
   - **Mutation check:** disabling reuse detection makes its test fail.
   - **End-to-end:** the full auth and discovery flow through the Vite proxy.
   - **Visual review:** 7 pages at desktop width and 2 at 390 px.
8. **Did all tests pass?** Yes. Verification found and fixed four real defects:
   - Hindi search split words into single letters, because combining marks were stripped.
   - The typo threshold missed letter swaps; it was 0.45, measured and lowered to 0.40.
   - The exclusion constraint was rejected by PostgreSQL as not immutable; fixed with an immutable helper function.
   - A demo description was inaccurate, and seed re-runs didn't refresh demo copy.
9. **Known issues and limits:**
   - Rate limits are per API instance (Phase 9 adds shared counters).
   - The breached-password check is a small local list (a full check is planned for Phase 9).
   - The show page explains that seat selection is coming rather than offering it (Phase 3).
   - No admin UI until Phase 8.
   - Password reset and guest checkout are not built.
10. **Next phase:** Phase 3, 2D seat selection, after approval.

### Phase 3 report (2026-12-03)

1. **What was implemented?** Customers can open any on-sale show and choose seats on a live map of the real hall:
   - **Drawn to scale:** curved rows, aisles, pillars and balconies, from coordinates stored in PostgreSQL.
   - **Seat states:** available, held by someone else, booked and not for sale, each distinguishable without colour.
   - **Selection:** up to 10 seats, with a live total, whether the seats are together, and each seat's view score and distance to the screen.
   - **Ways to use it:** mouse, touch (pinch and drag) and keyboard, with screen-reader labels.

   Theatre managers create hall layouts from a compact description (sections, rows, seat blocks, pitch, rake, curve). The server validates the geometry, scores every seat's view, and freezes each published version.

2. **Files created:**
   - **Geometry package:** `packages/venue-geometry/*` (generator, validator, view metrics, tests).
   - **Contracts:** `packages/contracts/src/layout.ts`.
   - **API:** `apps/api/database/schema/layouts.ts`, migrations `0005`–`0006`, `database/seeds/demo-layouts.ts` and its spec, `src/modules/layouts/*` (store, reader, service, controller, module), `test/integration/layouts.int.test.ts`.
   - **Web:** `src/api/seating.ts`, `src/features/seat-map/*` (model, selection, viewport, seat shape, map view, legend, selection panel, container, tests), `src/design-system/WheelchairIcon.tsx`, `src/test/layout-fixture.ts`.
3. **Files modified:**
   - **Contracts:** errors (`LAYOUT_*`), and `layoutId` on show details.
   - **API:** schema (halls, shows), shows service (open sales), discovery (`layoutId`), the seed runner, test fixtures, the migration test, and the vitest config.
   - **Web:** the show page, the fixtures, and the discovery test.
   - **Docs:** `docs/03`, `04` and `05` implementation notes.
4. **How does it work?**
   - **Generation:** `generateLayout` turns a spec into seats in hall coordinates (metres). `validateLayout` rejects impossible halls. `computeViewMetrics` casts rays from each seat's eye to 45 points on the screen against the heads in front and pillars, then combines viewing angle, off-axis angle, neck angle and obstruction into a 0–100 score.
   - **Storage:** layouts are stored with their seats and frozen by database triggers once published.
   - **Opening sales:** this freezes the show's layout and creates one `show_seats` row per sellable seat.
   - **Seat map:** combines the cached layout with live states polled every 15 seconds. The SVG is drawn in metres, and upper floors are drawn as separate bands.
5. **Dependencies introduced:**
   - **`fast-check`:** dev-only, for property-based tests.
   - **Workspace links:** `@theatre-buddy/venue-geometry` is linked into the API and the web app.
6. **Database changes:**
   - 7 new tables: `hall_layouts`, `screens`, `layout_sections`, `layout_rows`, `seats`, `layout_elements`, `show_seats`.
   - 5 new enums.
   - `halls.active_layout_id` and `shows.layout_id`.
   - Immutability triggers, plus `show_seats` CHECKs and partial indexes.
   - The development database was backfilled: 8 layouts, 200 shows and 41,550 seat rows.
7. **Tests performed:**
   - **Automated, 236 in total:**
     - Contracts (25).
     - Geometry (23): golden numbers, every validation rule, physical sanity (a flat floor obstructs, a pillar obstructs), 1,000-run property tests, a performance guard.
     - API unit (47), including validity of every demo layout.
     - API integration (75): layout creation and errors, publish and archive, database-level immutability, seat inventory on open-sales, layout-based pricing, seat-map states including expired holds, CHECK constraints, seed backfill.
     - Web (66): model, selection, grouping, keyboard, limit, zoom, taken-seat notice, multi-floor plan.
   - **End-to-end:** the APIs against seeded data.
   - **Visual review:** 4 halls at desktop width, and mobile.
8. **Did all tests pass?** Yes. Verification found and fixed these real defects:
   - **Overlap check too strict:** curved rows were falsely flagged as overlapping. The check now uses an exact rotated-rectangle test.
   - **Curved-row clearance:** a property test exposed that curved rows can collide with the section in front. This is now documented, with a permanent regression test.
   - **Two invalid demo layouts:** a missing row label, and rows wider than the hall.
   - **Hooks misuse:** React-hooks errors from writing a ref during render and calling `setState` in an effect.
   - **Five visual problems:** the pillar wasn't drawn; the balcony overlapped the stalls; the wheelchair emoji ignored the palette; the glow had hard edges; the mobile map was letterboxed.
   - **Zoom controls covering seats:** they sat over the right-hand seats on narrow screens.
9. **Known issues:**
   - **One unexplained test run:** 3 integration tests stalled about 98 s, right after the dev servers were stopped. It did not reproduce in three later runs, each about 3.5 s; it's being watched.
   - **Large layout response:** about 193 KB uncompressed for 336 seats. It's cached forever, but response compression (Phase 9) should shrink it a lot.
   - **Polling, not live updates:** seat states refresh every 15 s until Phase 6 adds them.
   - **No reserve button yet:** holds arrive in Phase 6.
   - **No booked or held seats in real data:** they can't exist until Phases 6–7.
   - **No admin layout editor yet:** that's Phase 8; layouts are created through the API and seeds.
10. **Next phase:** Phase 4, intelligent group seating, after approval.

### Phase 4 report (2026-12-03)

1. **What was implemented?** A group seat finder on every show page. You choose how many people (1–10) and what matters most (best view, balanced, lowest price). Theatre Buddy suggests up to five ranked seat sets, each with its total price and plain-language reasons. Hovering a suggestion highlights it on the map, and one click selects it.
   - **Side by side** is offered first.
   - **When no block fits**, it suggests two blocks directly behind each other or either side of an aisle.
   - **In nearly full shows**, it suggests seats genuinely close together.

   Wheelchair spaces are reserved for groups who need them, and a group gets exactly as many as it asks for.

2. **Files created:**
   - **Algorithm package:** `packages/group-seating/*` (context, contiguous, splits, cluster, recommend, test hall DSL, tests).
   - **Contracts:** `packages/contracts/src/group-seating.ts`.
   - **API:** `apps/api/src/modules/group-seating/*`, `apps/api/test/integration/group-seating.int.test.ts`.
   - **Web:** `apps/web/src/features/group-seating/{GroupFinder.tsx,group-finder.test.tsx}`.
3. **Files modified:**
   - **Contracts:** errors (`SHOW_NOT_ON_SALE`).
   - **API:** app module, package dependencies and tsconfig references.
   - **Web:** `api/seating.ts`; the seat map (highlight halo, zoom toolbar moved above the map) and the selection container.
   - **Docs:** `docs/04` and `06` implementation notes.
4. **How does it work?** The API loads the show's seats with live states, builds a seat graph, and runs the pure recommender (docs/06):
   - **Side by side:** a sliding window over runs of free adjacent seats, scored in O(1) per window with prefix sums.
   - **Two blocks:** run pairs in neighbouring rows or across an aisle.
   - **Clusters:** nearest neighbours from up to 10 seeds.

   Results are de-duplicated, spread across the hall (at most 2 per row block), and returned with reasons. Total complexity is O(S log N) for the main phase.

5. **Dependencies introduced:** none new. `fast-check` is reused for property tests.
6. **Database changes:** none (read-only queries over existing tables).
7. **Tests performed:**
   - **Automated, 271 in total:**
     - Algorithm (22): every rule, both split shapes, cluster fallback, wheelchair fairness, diversity, determinism, 1,000-run property test (validity, exact wheelchair count, cluster closeness, ordering), and a 3,000-seat performance guard.
     - API integration (6): live states including expired holds, split fallback, filters, validation, shows not on sale.
     - Web (7): request contents, highlighting, choosing, taken seats, empty, fallback and stale results, errors, size limits.
   - **Mutation checks:** the orphan penalty and the exact wheelchair rule are each caught by their tests.
   - **Real-data check:** run on the seeded halls, with screenshots at desktop and mobile widths.
8. **Did all tests pass?** Yes. Verification on real data found and fixed two genuine fairness and honesty bugs that no unit test had covered:
   - one wheelchair user was given two wheelchair spaces;
   - a "close together" suggestion paired a front-row wheelchair space with back-row seats.

   It also found the zoom controls covering a curved screen line. Each bug now has a regression test.

9. **Known issues:**
   - Suggestions are advice; seats are reserved only when holds arrive in Phase 6.
   - The finder has no category or budget controls in the UI, though the API supports both.
   - Suggestions don't refresh automatically. Instead the panel says when the seat map has changed since the search.
10. **Next phase:** Phase 5, the 3D theatre experience, after approval.

### Phase 5 report (2026-12-03)

1. **What was implemented?** Every show page now has a 3D view of the hall. From the seat map, "View from B7" (or a `?view=B7` link) opens the view from that seat, drawn from the same coordinates as the 2D map and the view metrics.
   - **Seat view:** the camera sits at the seat's eye position, looks at the middle of the screen with a fixed 50° field of view, and can only turn (70° left or right, 25° down, 45° up).
   - **Overview:** orbit the whole hall and click any seat to view from it.
   - **Transitions:** a 900 ms camera flight while the page dims ("house lights down"); a direct cut for people who prefer reduced motion.
   - **Controls:** previous and next seat (also the arrow keys), reset camera, fit screen (clearly labelled as wider than the eye sees), show audience (the heads the obstruction figure assumes), and full screen with a fixed-overlay fallback.
   - **Metrics panel:** distance, distance in screen widths, horizontal viewing angle, off-centre angle, angle up to the top, share that could be hidden, and view score, each rated good, fair or poor with a plain sentence.
   - **2D sync:** picking a seat in 3D moves the 2D map's focus to it; "Select B7" in the viewer uses the 2D selection rules; one back press closes the viewer.
   - **Robustness:** without WebGL (or if the renderer fails) a to-scale side view and plan with the sightlines replace the canvas, with the same metrics. A lost WebGL context pauses with a restart button. Seats whose geometry would put the camera at NaN, outside the hall or behind the screen get a clear message instead of a view.
2. **Files created:**
   - **Web, `apps/web/src/features/seat-view-3d/`:**
     - viewer shell: `SeatViewer`, `ViewerToolbar`, `ViewerSkeleton`, `ViewerErrorBoundary`, `ViewFromSeatButton`;
     - hooks and loading: `useSeatViewParam`, `useFullscreen`, `useReducedMotion`, `loadCanvas`;
     - lazy chunk: `AuditoriumCanvas`, `camera/CameraRig`, `interaction/useLookAround`, and `scene/` components (`Hall`, `Risers`, `Screen`, `SeatInstances`, `Elements`, `AudienceHeads`, `ViewedSeatMarker`, `Lighting`, `seat-models`);
     - pure logic: `scene/{seat-instances,riser-steps,screen-geometry,scene-data}.ts`, `camera/{seatCamera,constraints,transition}.ts`, `overlays/metric-explanations.ts`, `quality/quality.ts`, `fallback/sightline.ts`;
     - DOM panels: `overlays/ViewMetricsPanel.tsx`, `fallback/SightlineDiagram.tsx`;
     - tests: `scene/scene-builders.test.ts`, `camera/camera.test.ts`, `viewer-logic.test.ts`, `seat-view.test.tsx`, `seat-view-canvas.test.tsx`.
3. **Files modified:**
   - **Web:** `features/seat-map/ShowSeatSelection.tsx` (renders the viewer, the "View from" entry and chunk prefetch; additive) and `features/seat-map/SeatMapView.tsx` (two optional props: `onFocusSeat`, `revealSeatId`); `apps/web/package.json`, `pnpm-lock.yaml`.
   - **Docs:** `docs/05` §13 implementation notes.
   - **Not touched:** `SelectionPanel.tsx`, `model.ts`, the API, contracts, `packages/venue-geometry`.
4. **How does it work?**
   - **Scene:** pure builders turn the layout payload into instance transforms, stepped floors, the screen band and element boxes. React Three Fiber renders them on demand (only when the camera moves), in at most 10 draw calls: one `InstancedMesh` per seat model, merged risers and elements.
   - **Seat colours:** they come from the same seat model as the 2D map, so live state changes show in both.
   - **Camera:** eye and target come from `seatEye` and `screenCentre` in `venue-geometry`, and are validated first. drei `CameraControls` handles the overview orbit with limits. A small rig flies between poses (eased position, quaternion slerp) and pins the camera at the eye in seat view.
   - **URL:** the viewed seat lives in the URL, so links can be shared and the back button works.
   - **Code splitting:** everything that imports Three.js sits behind one dynamic import, prefetched when the browser is idle.
5. **Dependencies introduced:**
   - **`three` 0.187:** the WebGL renderer, scene graph, maths and geometry.
   - **`@react-three/fiber` 9.8:** React renderer for Three.js. The scene is declared as components, shares React state with the booking UI, and renders on demand.
   - **`@react-three/drei` 10.7:** only `CameraControls` (orbit with polar, distance and boundary limits), which pulls in `camera-controls`. drei is tree-shaken (`sideEffects: false`).
   - **`@types/three`** (dev).
   - None needs a build script, so `allowBuilds` is unchanged.
6. **Database changes:** none. No API or contract changes either.
7. **Tests performed:**
   - **Automated, 234 in the gate plus 81 API integration tests:**
     - contracts (25), group seating (22), venue geometry (23), API unit (47);
     - web (117, of which 44 are new):
       - scene builders: instance transforms equal seat positions and rotations; one mesh per model; 3D positions projected top-down equal the 2D map's; invalid seats rejected; colours; risers per row, curved steps, balcony slabs, outward triangles; flat and curved screen geometry; element boxes; invalid hall;
       - cameras: golden eye and target values; NaN, outside the hall, behind the screen; curved screen depth; yaw and pitch clamping, including steep balconies; drag direction; heading convention; fit-screen FOV fits every corner; overview inside orbit limits; transition kinds and easing;
       - logic: metric explanations and thresholds, quality tiers and the DPR clamp, sightline diagram;
       - viewer without WebGL: opens via `?view=` with the diagrams and the exact metrics, opens from the 2D map, back closes, previous and next seat (buttons and arrow keys) change the metrics, close returns to the map with the seat focused, select and deselect sync to 2D, booked seats can't be selected, unknown seat, invalid geometry;
       - viewer with a stand-in canvas: loading progress steps, camera controls reach the scene, a 3D pick moves the view and the 2D focus, then selects through the 2D rules, house lights dim during a flight, context loss and restart, renderer failure fallback, fixed-overlay full screen with Esc.
   - **Bundle:** `vite build` emits `AuditoriumCanvas-*.js` at 979 KB, 258 KB gzip (budget 300 KB). Three.js does not appear in the main bundle (170.6 KB gzip).
   - **Visual check:** headless Chrome (SwiftShader) against the seeded database on ports 3105 and 5175. Orbit Screens "Screen 2": A1 (front left), E8 (centre), J16 (back right), D3 (behind the pillar), the overview, fit screen, show audience, and 500 px mobile. Also the balcony hall (P11, M12 under the balcony), the IMAX curved screen (H5 and overview), the no-WebGL fallback (`--disable-3d-apis`), and the dimmed mid-flight state.
8. **Did all tests pass?** Yes: lint, typecheck, format, all unit and component tests, the build, and the integration tests. The visual check found and fixed two real defects:
   - **Screen flicker:** the screen z-fought with the front wall, so it rendered as a dotted pattern. The wall now stands 0.3 m behind the picture.
   - **Viewed-seat marker hidden:** the seats around it covered the ring in the overview. It is now a halo drawn on top.

   It also found the hall too dark to read, so the lighting was tuned. Writing the tests also exposed that the "View from" entry forgot a seat opened by deep link once the viewer closed; that is fixed and tested.

9. **Known issues:**
   - **Picking only views:** picking a seat in 3D does not select it. Selection is an explicit "Select B7" in the viewer, as in docs/05 §8, so comparing seats by clicking doesn't fill the selection.
   - **Portrait framing:** on portrait phones the default overview crops the hall's sides (the user can orbit), and seat view shows less of a wide screen. That is honest at a 50° vertical FOV, and "Fit screen" shows the whole picture.
   - **No Playwright screenshot diffs:** screenshots are manual, because Playwright isn't in the toolchain yet (Phase 9).
   - **Not checked on a real phone:** checks covered a desktop, SwiftShader and a 500 px headless viewport only.
   - **Build warning:** Vite warns that the 3D chunk and the main bundle exceed 500 KB minified. The 3D chunk is within its 300 KB gzip budget, and the warning was left as is.
   - **R3F deprecation warning:** R3F 9.8 logs a three.js `Clock` deprecation in the console. It is harmless and comes from the library.
   - **Plain screen:** the screen shows a plain warm-white picture; a poster or trailer texture is a docs/05 §11 extension.
10. **Next phase:** Phase 6, the real-time reservation engine, after approval.

### Phase 6 report (2026-12-03)

1. **What was implemented?** Customers can now reserve seats, and every open seat map updates live.
   - **Reserve seats:** choose up to 10 seats and press **Reserve seats**. Signed-out customers are sent to sign in and come back to the same selection. The seats are held for the theatre's hold time (8 minutes by default). The panel says "Seats reserved until 8:12 pm" with a countdown on the server's clock. It offers **Keep them 2 more minutes** once, and **Change seats**, which releases the hold and keeps the seats selected. A reload or a second device finds the same reservation. When time runs out, the seats are released and the page says so. Payment opens in Phase 7, and the panel says so instead of showing a pay button.
   - **Never sold twice:** a hold is all-or-nothing and the database decides. Seats are locked in a fixed order and re-checked under the lock. An expired hold is free the moment it expires, even before the sweeper runs. If someone else got a seat first, it is marked taken at once and the rest of the selection is kept.
   - **Live updates:** every change is written to the outbox in the same transaction. The worker relays it through PostgreSQL `NOTIFY`, and every API instance pushes it over Socket.IO to the browsers watching that show. Browsers apply only the next version and refetch on any gap. While the connection is down, the map shows "Live updates paused" and polls every 15 seconds.
   - **Worker:** a separate process with leader election, the hold sweeper, the outbox relay, the invariant checker and outbox retention.
2. **Files created:**
   - **Database:** `apps/api/database/schema/reservations.ts`, migrations `0007_reservations.sql` and `0008_reservation_invariants.sql` (with snapshots).
   - **API:** `apps/api/src/modules/reservations/*` (domain, use cases, infrastructure, jobs, HTTP controller, facade, unit tests), `apps/api/src/modules/realtime/*` (gateway, `LISTEN` listener, message parsing), `apps/api/src/platform/jobs/{leader-election,job-loop}.ts`, `apps/api/src/platform/outbox/outbox-relay.ts`, `apps/api/src/platform/database/pg-listener.ts`, `apps/api/src/worker.ts`, `apps/api/src/worker-runtime.ts`.
   - **API tests:** `test/helpers/reservations.ts`, `test/integration/{holds,reservations-race,realtime,worker}.int.test.ts`.
   - **Contracts:** `packages/contracts/src/{holds,realtime}.ts`, `holds.test.ts`.
   - **Web:** `apps/web/src/api/holds.ts`, `apps/web/src/realtime/{live-socket,useShowLiveUpdates}.ts` and their tests, `apps/web/src/features/reservation/*` (hook, hold panel, countdown, session storage, tests), `apps/web/src/test/fake-socket.ts`.
3. **Files modified:**
   - **Contracts:** the error catalog (a new block at the end) and index exports.
   - **API:** schema (`show_seats.hold_id` foreign key, barrel), app module, config (`WORKER_STATUS_PORT`), the Socket.IO adapter in `configure-http.ts`, and `package.json` (dependencies, `dev` also runs the worker, `start:worker`).
   - **API tests (behaviour intentionally changed):**
     - The `group-seating` and `layouts` integration tests now create real holds instead of pointing `hold_id` at a made-up id, which the new foreign key forbids.
     - The migrations test expects the two new tables and 9 migrations.
     - The config unit test expects the new `worker` setting.
     - `test-database.ts` runs the invariant checker before dropping each test database.
   - **Web:**
     - Seat map: the `M` "reserved for you" state with a clock badge, a legend entry, an action slot in the selection panel, and live updates and reserving in `ShowSeatSelection`.
     - `api/client.ts`: problem `meta` on `ApiError`.
     - Tests: the setup installs a fake socket and clears `sessionStorage`; `mockApi` supports 204 responses.
     - `vite.config.ts`: Socket.IO proxy with `ws: true`; the `ShowPage` comment.
   - **Docs and config:** `docs/04` and `docs/07` implementation notes, `.env.example`.
4. **How does it work?** See docs/07 §12 and docs/04 §16. Each operation is one PostgreSQL transaction:
   - Locks are always taken in the same order: the caller's own hold, then seats by id, then other holds only with `SKIP LOCKED`, then the show row last.
   - The `UPDATE` repeats the availability rule, and the version bump plus outbox insert is the final statement.
   - Idempotency keys are claimed before the work and completed inside the same transaction.
   - The worker's leader relays the outbox in id order with `pg_notify`. The API's `LISTEN` connection emits to Socket.IO rooms. The browser patches its TanStack Query cache only when `version === local + 1`.
5. **Dependencies introduced:** `@nestjs/websockets`, `@nestjs/platform-socket.io` and `socket.io` (API), and `socket.io-client` (web, plus an API dev dependency for tests). None needs install scripts.
6. **Database changes:**
   - `0007_reservations`: the `hold_status` enum, `seat_holds`, `seat_hold_items`, the partial unique index `one_live_hold_per_owner_per_show`, the `(owner_key, idempotency_key)` unique constraint, an expiry index, and the `show_seats.hold_id` foreign key.
   - `0008_reservation_invariants`: the `reservation_invariant_violations()` function.
7. **Tests performed:**
   - **Automated, 343 in total:** 227 unit and component tests (contracts 29, venue-geometry 23, group-seating 22, API 61, web 92) and 116 API integration tests against real PostgreSQL.
   - **Race tests** (docs/07 §10), run 5 times in a row with no failure:
     - 100 concurrent HTTP requests for one seat: exactly 1 success, 99 `SEAT_UNAVAILABLE`, no 5xx.
     - (A,B), (B,C), (C,A) concurrently, 1,000 times: one winner each round, no deadlock, no seat in two holds.
     - Random overlapping requests from 20 customers; one live hold per customer under concurrency; 10 concurrent retries with one key.
     - Expiry takeover; sweeper vs. extend in both orders, using barrier transactions.
   - **Realtime end to end** (the worker relay runs in-process):
     - Two `socket.io-client` clients receive ordered deltas after a hold and a release.
     - A stale `knownVersion` gets `resync: true`; oversized payloads become `show:resync_required`.
     - Hold rooms are owner-only and receive `hold:expiring` and `hold:expired`.
   - **Worker:** the sweeper releases and emits; one leader at a time; a follower takes over when the leader stops; the leader steps down when its session is killed.
   - **Web:**
     - Delta ordering: a contiguous delta is applied, a gap refetches, resync works, and the status pauses and reconnects.
     - Reserve flow: sign-in redirect that keeps the selection, success with countdown, conflict, network retry with the same key, extend, release, restore after reload, and expiry by event and by countdown.
   - **Manual end to end** on a separate database (`theatre_buddy_p6`), with the API on 3106, the worker on 3107 and the web app on 5176:
     - Two socket clients connected through the Vite proxy saw each hold and release within **9–19 ms (median 10.5 ms)** over 10 rounds, in version order and identical on both.
     - SIGTERM stops the worker cleanly.
     - The per-customer limit (10 per minute) triggered as expected.
8. **Did all tests pass?** Yes: lint, typecheck, format, all unit and integration tests, and the build. Verification found and fixed one real bug: a socket that asked to join its hold room immediately after connecting could be refused, because its handshake token was still being verified. Every handler now waits for that check.
9. **Known issues:**
   - **No payment yet:** reservations simply expire. Checkout arrives in Phase 7 through the facade in `modules/reservations/index.ts`.
   - **Per-customer rate limits are in memory** (one API instance), like the other limits (ADR-014).
   - **No Playwright two-browser test yet:** Playwright arrives in Phase 9. The same path is covered by the socket-client integration test and the manual check.
   - **Web bundle:** the main chunk is 582 KB (178 KB gzipped), so Vite warns about chunks over 500 KB; `socket.io-client` is part of it. Code splitting is Phase 9 work.
   - **`ORPHAN_SEAT_RULE`** (no single-seat gaps) is not enforced, because no theatre asks for it yet.
10. **Next phase:** Phase 7, payment and tickets, after approval.

### Phase 7a report: payments and tickets core (2026-12-03)

1. **What was implemented?** The building blocks for paying and getting tickets. None of them needs the database, so this part ran in parallel with Phase 6 (holds):
   - **Pricing:** the server computes every price: seat subtotal, coupon discount, convenience fee and tax. Totals always add up exactly, in whole paise.
   - **Booking lifecycle:** the booking state machine from docs/07 §3.3 (pending payment → booked, expired, cancelled, refunded) as a checked table.
   - **Payments:** one payment-provider interface with two implementations. The FAKE provider is a simulator for development and tests. The Stripe adapter is for Stripe test mode.
   - **Tickets:** signed QR codes that door staff can verify offline, with key rotation.
   - **Email:** the booking confirmation ("Booked: …") with a QR code per seat, sent over SMTP.

   No endpoints, tables or screens yet: those are Phase 7b.

2. **Files created:**
   - **Contracts:** `packages/contracts/src/checkout.ts`, `checkout.test.ts`.
   - **API, bookings:** `apps/api/src/modules/bookings/domain/{pricing,booking-state-machine}.ts` and their specs.
   - **API, payments:** `apps/api/src/modules/payments/{payments.module.ts,payments.module.spec.ts}` and `providers/{payment-provider.interface,fake-payment.provider,stripe-payment.provider}.ts`, with specs for both providers.
   - **API, ticketing:** `apps/api/src/modules/ticketing/{ticket-signer,qr,ticketing.module}.ts`, `ticket-signer.spec.ts`.
   - **API, notifications:** `apps/api/src/modules/notifications/{booking-confirmation-email,smtp-email-sender,notifications.module}.ts`, `booking-confirmation-email.spec.ts`.
   - **Integration test:** `apps/api/test/integration/email.int.test.ts`.
3. **Files modified:**
   - **Shared files, appended only:** `packages/contracts/src/index.ts` (export), `errors.ts` (new block), `apps/api/src/app.module.ts` (three modules), `.env.example`, `apps/api/package.json` (pnpm sorts dependency keys alphabetically), `pnpm-lock.yaml`.
   - **API:** `platform/config/{config.schema,load-config,load-config.spec}.ts` (new variables, appended), `scripts/generate-jwt-key.mjs` (also prints a ticket key).
   - **Docs:** implementation notes in `docs/07` §12 and `docs/08` §8.
4. **How does it work?**
   - **Pricing:** `calculatePrice()` is pure. Percentages use exact BigInt arithmetic, rounded half up once per component. The total is the sum of the rounded parts.
   - **Coupons:** never throw. They come back with a reason (expired, wrong theatre, minimum order and so on). Checkout will turn that reason into `COUPON_INVALID`.
   - **Providers:** both turn provider states into our own payment statuses and provider events. Webhook signatures are checked on the raw body; a bad signature is a 400.
   - **FAKE webhooks:** HMAC-signed like Stripe's. Tests can also replay a webhook (same event ID) and shuffle the order of events.
   - **Tickets:** `v1.<payload>.<Ed25519 signature>`. The payload carries a key ID, so several public keys can verify while keys rotate.
   - **Email:** the QR codes are attached as PNG images and shown inline. Gmail and Outlook do not render SVG.
5. **Dependencies introduced:**
   - `stripe` 23.2: the official SDK. It also provides the webhook verification and test helpers.
   - `nodemailer` 10.6: SMTP.
   - `qrcode` 1.5: QR codes as SVG and PNG.
   - Dev only: `@types/nodemailer`, `@types/qrcode`, and `fast-check` (already used in the packages) for property tests.
   - None of these needed install scripts.
6. **Database changes:** none (by design; Phase 6 owns migrations this round).
7. **Tests performed:**
   - **New tests, 201 in total:**
     - Contracts (15).
     - Pricing (26), including three property tests of 500–1,000 runs: the totals identity, the tax rounding bound and monotonicity.
     - State machine (67): all 9 allowed and 54 forbidden transitions, plus reachability.
     - FAKE provider (20).
     - Stripe adapter (33): request shapes, idempotency keys, retries, error mapping, status mapping, and webhooks that are valid, tampered, re-serialised, expired or signed with the wrong secret.
     - Ticket signer and QR (22): round trip, tampering, forged key ID, unknown key, rotation, offline verification, malformed input and QR size.
     - Email template (9): escaping and copy.
     - Module wiring (2) and config (6).
     - One Mailpit integration test that sends a real email and reads it back through the Mailpit API, including the inline QR bytes, then deletes it.
   - **QR size:** a typical token is 260 characters, which makes a **QR version 12 code (65 × 65 modules) at error correction M**. The worst case also fits version 12.
8. **Did all tests pass?** Yes: lint, typecheck, format check, every unit and integration test, and the build (counts in the final gate below). Two problems were found and fixed during the work:
   - Mailpit's delete endpoint answers plain text, not JSON.
   - Stripe encodes `expand` as `expand[0]`.
9. **Known issues:**
   - **Stripe needs real test keys.** No keys were available, so Stripe test mode has **not** been exercised end to end: no real PaymentIntent, no real webhook delivery. The adapter is verified only against the official SDK with a mocked HTTP layer and Stripe's own signature helpers. To try it, set `PAYMENT_PROVIDER=STRIPE` and the three `STRIPE_*` keys, and run `stripe listen` once the 7b webhook endpoint exists.
   - **Tax base differs from the docs/04 example.** Tax includes the convenience fee, so the docs/04 §8 example total would be ₹1,917.50, not ₹1,908.50.
   - **Payment expiry.** Stripe PaymentIntents don't expire, so the booking-expiry job must cancel them.
   - **Zero totals.** A booking that costs nothing (for example, a 100 % coupon) cannot go through Stripe, which has a minimum charge. Phase 7b must confirm such bookings without a payment.
   - **Ephemeral ticket keys in development.** QR codes stop verifying after a restart unless `TICKET_SIGNING_PRIVATE_KEY` is set.
   - **`GUEST_NOT_VERIFIED`** is not added yet, to avoid clashing with Phase 6's error codes.
10. **Next phase:** Phase 7b (database-backed checkout, payments, webhooks, tickets and the checkout UI), after Phase 6 merges. See the remaining-work checklist under "Phase 7a" above.

### Phase 7 report: payment and tickets (2026-12-04)

1. **What was implemented?** Customers can now pay for the seats they reserved and get their tickets.
   - **Checkout:** "Continue to payment" on the reserved-seats panel opens a summary with the seats, the server's price (tickets, discount, convenience fee, tax), a coupon field and the countdown. "Pay ₹X" turns the reservation into a booking that must be paid within 7 minutes (never more than 20 minutes after the seats were first reserved). If the price changed, the customer sees the new total before paying. A booking that costs nothing is confirmed at once.
   - **Payment:** in development a clearly marked test page offers "Pay successfully" and "Decline the card"; with `PAYMENT_PROVIDER=STRIPE` and a publishable key, the Stripe Payment Element is shown instead. A pending page asks the provider for the result and polls until the booking is confirmed, the card was declined ("Try again" or "Release seats"), or the payment came too late (explained, and refunded).
   - **Confirmation:** booking reference, seats, totals and a QR code per seat; the same codes arrive by email. "My bookings" lists every booking, newest first.
   - **Cancellation:** unpaid bookings can be released any time; paid bookings get a full refund until 2 hours before the show.
   - **Door scanning:** theatre staff verify a QR code with `POST /tickets/verify`; the first scan is accepted and every later scan says "already used".
   - **Behind the scenes:** provider webhooks are stored in a durable inbox and processed by the worker. Duplicate and out-of-order events change nothing. A payment that arrives after the seats were given to someone else is refunded automatically; so is a second charge for the same booking. Before a booking expires, the provider is asked whether it was paid after all, and a 5-minute job catches webhooks that never arrived.
2. **Files created:**
   - **Database:** `apps/api/database/schema/{bookings,payments,ticketing}.ts`, migrations `0009_bookings_payments_tickets.sql` and `0010_booking_triggers_and_invariants.sql` (with snapshots).
   - **API, bookings:** `modules/bookings/{bookings.module,checkout-deps}.ts`, `domain/{booking-ref,cancellation-policy,checkout-timing}.ts` (+ specs), `application/{checkout,booking-transitions,cancel-booking,read-bookings}.ts`, `infrastructure/{bookings.repo,pricing.repo,seat-label-order}.ts`, `http/{bookings.controller,idempotency-key}.ts`.
   - **API, payments:** `domain/payment-status.ts` (+ spec), `application/{payment-attempts,record-payment-status,refunds,webhooks,reconciliation}.ts`, `infrastructure/payments.repo.ts`, `http/payments.controller.ts`, `providers/fake-webhook-loopback.ts` (+ spec).
   - **API, tickets and email:** `modules/ticketing/application/{issue-tickets,tickets}.ts`, `http/tickets.controller.ts`, `modules/notifications/application/{enqueue,confirmation-email.job}.ts`, `platform/logging/log-sink.ts`.
   - **API tests:** `test/helpers/checkout.ts`, `test/integration/{checkout,payments,tickets,checkout-worker}.int.test.ts`.
   - **Web:** `api/bookings.ts`, `lib/useNow.ts`, `features/checkout/*` (checkout, coupon, payment, Stripe loader, pending), `features/bookings/*` (confirmation, tickets, cancel, My bookings), `test/checkout-fixtures.ts`, and their tests.
3. **Files modified:**
   - **Contracts:** `checkout.ts` (cancellation info, history, webhook acknowledgement, FAKE page) and its test.
   - **API:** schema barrel and `show_seats.booking_id` FK (`layouts.ts`), seed (two demo coupons), `app.module.ts`, `main.ts` (`rawBody: true`), config (`WEB_BASE_URL`), reservations facade (`releaseBookedSeats`, `rebookSeatsForLatePayment`, idempotency exports), payments module (FAKE webhook loopback), FAKE provider (`complete()` takes an optional outcome), worker runtime and entry point (checkout jobs), module comments, `vitest.config.ts` (integration files run 4 at a time).
   - **API tests (behaviour intentionally changed):** `group-seating`, `layouts` and `holds` integration tests create real booking rows instead of a made-up `booking_id` (the new foreign key forbids it); the migrations test expects the new tables and 11 migrations; the config unit test expects the new `web` setting; `test/helpers/app.ts` boots with `rawBody: true`; `test/helpers/reservations.ts` gained `insertBookingRow` and `bookSeatsDirectly`.
   - **Web:** hold panel ("Continue to payment"; a hold in checkout links to My bookings), routes, header and account links, `api/client.ts` (`apiBlob`), and the reservation test that asserted the old "Payment opens in the next release" text.
   - **Docs and config:** docs/03 §13, docs/04 §8 example and §17, docs/07 §13–§14, `.env.example`.
4. **How does it work?** See docs/07 §14 and docs/04 §17. In short: every state change is one PostgreSQL transaction with a fixed lock order (payment → booking → hold → seats → show → coupon); seats move only through the reservations facade; payment statuses only move forward; provider calls never run inside a transaction; the outbox and the email queue are written in the same transaction as the change they describe.
5. **Dependencies introduced:** none. The Stripe Payment Element is loaded from `js.stripe.com` by a small script loader.
6. **Database changes:** migrations `0009` (ten tables, enums, indexes, the `show_seats.booking_id` foreign key) and `0010` (`updated_at` triggers, booking invariants). Details in docs/03 §13.
7. **Tests performed:**
   - **Automated, 666 in total:** 517 unit and component tests (contracts 46, venue-geometry 23, group-seating 22, API 263, web 163) and 149 API integration tests against real PostgreSQL. The invariant checker (now with the booking rules) passes after every integration file.
   - **New integration coverage:** the happy path (hold → booking → FAKE webhook → CONFIRMED, seats BOOKED, tickets, one email queued and sent once); a webhook delivered 10 times concurrently and one success observed 10 times concurrently (one confirmation, one ticket set, one email); out-of-order events; an event that overtakes our own write; `PRICE_CHANGED`; `COUPON_INVALID`; two checkouts racing for a coupon's last use (exactly one wins); late payment with the seats gone (refunded) and after expiry (seats re-booked); a duplicate charge (refunded); reconciliation without a webhook; reconcile-before-expire; expiry; zero total; cancel inside and outside the window; history paging; ticket verify with 10 concurrent scans (one ACCEPTED, nine ALREADY_USED); wrong show, forged and garbled codes; the worker's jobs end to end.
   - **Manual end to end** on `theatre_buddy_p7b` (API 3108, worker 3109, Vite 5178): signed in as the demo customer, reserved seats, checked out with a coupon, paid on the FAKE page, saw the confirmation page with QR codes and the booking in My bookings; the email arrived in Mailpit with two inline QR images; the admin verified a ticket (ACCEPTED, then ALREADY_USED). Headless-Chrome screenshots were checked by eye.
8. **Did all tests pass?** Yes: lint, typecheck, format, unit, integration and build. Fixed during verification: two queries used one parameter as both an enum and text (PostgreSQL rejects that), seat labels sorted as text (B10 before B9), and integration files running all at once could exhaust PostgreSQL's 100 connections on the shared server (now four files at a time).
9. **Known issues:**
   - **Stripe has not been run against real Stripe** (no keys). The Payment Element path and the adapter are tested only with mocks.
   - **The FAKE provider is per process.** In development the worker cannot see payments created by the API, so its reconciliation treats them as unknown (cancelled after the deadline) and it cannot refund them; the success path does not need it. Tests run all jobs in one process.
   - **No tickets PDF** (optional); the QR codes are on the confirmation page and in the email.
   - **No `booking:status_changed` WebSocket event:** the pending page polls every 2 seconds.
   - **Web bundle:** the main chunk is 650 KB (198 KB gzipped), up from 582 KB; code splitting is Phase 9 work.
   - **Refunds of a used ticket:** the policy refunds a confirmed booking until 2 hours before the show even if a ticket was already scanned (only possible for early entry); revisit with the admin tools.
   - **No admin coupon API yet** (Phase 8): coupons come from the seed or SQL.
10. **Next phase:** Phase 8, the admin dashboard, after approval.

### Phase 8A report: venues (2026-12-04)

1. **What was implemented?**
   - **Overview** (`/admin`): shows today, occupancy today, sales today and over the last 7 days (with a daily bar chart and a table view), and today's shows with occupancy. Platform admins see every theatre; staff see the theatres they hold a `venue_staff_roles` row for. "Today" is each theatre's local day; capacity excludes blocked seats; sales are CONFIRMED bookings by local confirmation day (refunded or cancelled bookings drop out).
   - **Theatres** (`/admin/theatres`, `/new`, `/:venueId`): searchable, status-filtered, keyset-paged list; create (platform admins); edit settings (tax in %, fee in rupees, hold time in minutes); activate/deactivate; halls (add, rename, formats, deactivate, layout status); seat categories (add, edit). Box office and scanner staff see everything read-only.
   - **Layout editor** (`/admin/theatres/:venueId/halls/:hallId/layout`): row generator (rows, first label, seats per block with aisles between, category, standard/recliner), per-section pitch, seat width, aisle, start elevation, riser and curve radius; several sections and balconies (floor level, with a balcony edge); per-row blocks, wheelchair spaces, recliner rows, unsellable seats and stagger offset; pillars and other obstructions; hall size; screen type (flat/curved/IMAX), size, elevation and curvature. Live preview with the customer 2D seat map and the lazily loaded 3D view (clicking a seat selects its row). Validation report from `validateLayout` plus the theatre's categories, field errors next to each field with links from the report, server errors (`VALIDATION_FAILED` fields, `LAYOUT_INVALID` issues) mapped onto the same places. Save draft, "Check on the server", publish (with confirmation, without duplicating an already saved draft), version history with load and publish. Starts from the hall's published layout, `?from=<layoutId>`, or a starter layout.
2. **API added** (module `apps/api/src/modules/admin-venues/`, all `@Roles('PLATFORM_ADMIN', 'STAFF')`, scoped in `AdminVenuesService`; unknown ids 404, other theatres 403):
   - `GET /admin/overview`
   - `GET /admin/cities` (all cities, for the create form; the public list only has cities with active theatres)
   - `GET /admin/venues?q=&status=&cityId=&limit=&cursor=` and `GET /admin/venues/{id}` (with halls, categories and the caller's `access`)
   - `GET /admin/halls/{id}`, `GET /admin/halls/{id}/layouts` (version history), `GET /admin/layouts/{id}/spec`
   - `POST /admin/halls/{id}/layouts/validate` (dry run, managers only, not a write so not audited)
   - Writes reuse the existing catalog and layouts endpoints (all audited). No new writes, no migration, no new error codes.
3. **Contracts:** `packages/contracts/src/admin-venues.ts`.
4. **Tests:** API unit 16 (overview arithmetic, scope, cursor, dry-run validation); integration `admin-venues-authz.int.test.ts` 22 (authorization matrix for every endpoint added or relied on: anonymous 401, customer 403, staff of another theatre 403, box office 403 for changes, manager and admin allowed; scoping; paging/search; overview numbers on a seeded fixture; audit completeness and no audit rows for refused calls); web 51 (editor logic 23, editor flows 11, theatre pages 12, overview 5). Gate: lint, typecheck, format, test, test:integration, build all pass.
5. **Manual run** on `theatre_buddy_p8a` (API 3120, worker 3121, Vite 5190): two real FAKE-paid bookings, overview as admin and manager, a theatre, categories, hall and a 232-seat layout built and published in the editor, a show on it opened for sale and checked on the customer seat map; the manager sees only PVR Nexus and gets "You do not work at this theatre" for another one.
6. **Known issues / deviations from docs/09 and docs/04 §11:** drafts must pass validation to be saved (the existing layouts API rejects invalid specs), so work in progress is only kept in the open editor (a leave-page warning protects it); docs/04 lists `PUT /admin/layouts/{id}`, `generate-rows` and `validate` on a layout id: the generator runs in the browser and validation is a dry run per hall; docs/04 was not edited (shared file) — the endpoints above should be added to it at merge; the overview chart shows one series per currency.

### Phase 8C report: people and control (2026-12-04)

1. **What was built.** Platform-admin user management, the audit log viewer and coupon administration, API and web. Branch `phase-8c-people`.
   - **API** (`apps/api/src/modules/admin-people/`, all `@Roles('PLATFORM_ADMIN')`): `GET /admin/users?q=&role=&status=&cursor=&limit=`, `GET /admin/users/{id}` (profile, staff assignments, booking counts and the latest 5, the latest 5 sign-ins from `refresh_sessions` families, active session count), `GET /admin/users/{id}/bookings`, `PATCH /admin/users/{id}` (`role` and/or `status`, returns the updated user), `POST /admin/users/{id}/staff-roles` (`{ venueId, role }`), `DELETE /admin/users/{id}/staff-roles/{assignmentId}`, `GET /admin/audit-logs?actorUserId=&actor=&action=&entityType=&entityId=&venueId=&from=&to=&cursor=&limit=`, `GET /admin/audit-logs/facets`, `GET /admin/audit-logs/{id}` (with `before`/`after`), `GET|POST /admin/coupons`, `GET|PATCH /admin/coupons/{id}`, `GET /admin/lookups` (theatre and movie pickers).
   - **Suspension done properly:** the global `AuthGuard` now checks every verified access token against the account (`platform/auth/account-status.service.ts`, one primary-key lookup per authenticated request): suspended accounts get `403 ACCOUNT_SUSPENDED` at once, deleted ones `401`, and the role always comes from the database, so promotions and demotions apply to the very next request. Suspending revokes every refresh session in the same transaction (`SESSION_REVOKED` on refresh) and sign-in already refused suspended accounts.
   - **Safety rules:** no self-demotion or self-suspension (`409 CANNOT_CHANGE_OWN_ACCOUNT`); never the last active platform admin (`409 LAST_PLATFORM_ADMIN`). The active admins' rows are locked in id order before the rules are checked, and the actor must still be an active admin inside the transaction, so two admins demoting each other at the same moment cannot both succeed.
   - **Audit:** every write records before/after: `user.role.change`, `user.suspend`, `user.reactivate`, `user.staff.assign`, `user.staff.unassign`, `coupon.create`, `coupon.update`, `coupon.activate`, `coupon.deactivate`. The theatre filter follows entities to their theatre (halls, categories, layouts, shows, bookings, coupons, and staff assignments named in before/after), since `audit_logs` has no theatre column.
   - **Coupons:** validation is the shared `createCouponSchema`, which mirrors the pricing rules and the database CHECKs (PERCENT 1–10000 bps with an optional positive cap, FLAT positive, minimum order ≥ 0, end after start, limits ≥ 1, codes as checkout normalises them); the merged window is re-checked on PATCH; scope ids must exist. Usage is counted from `coupon_redemptions` (reserved, redeemed, released). Checkout code is unchanged.
   - **Web:** `/admin/users` (search, role and status filters, previous/next paging), `/admin/users/:id` (profile, role change and suspend/reactivate with inline confirmation, theatre staff assignments, bookings, sign-ins, link to the audit history), `/admin/audit` (filters in the URL, side-panel dialog with a field-by-field before/after diff), `/admin/coupons` (list with rules and usage, create/edit form in rupees and percent, deactivate/activate). Staff who open these URLs see "platform admins only" and no request is made.
2. **Database changes:** none (no migration).
3. **Tests:** API unit +19 (safety rules; coupon validation against `calculatePrice`/`couponRejection` with fast-check and against `loadCoupon`; paging helpers); API integration +33 in three files: the authorization matrix (`admin-people-authz.int.test.ts`: 14 endpoints × anonymous 401 / customer 403 / staff 403, admin allowed), users (search, detail, suspension with an old access token, refresh and sign-in refused, reactivation; live role changes; self-demotion; two admins demoting each other, 5 rounds, exactly one succeeds; staff assignment taking effect on the current token), coupons and audit (admin-created coupon applies at `POST /bookings/quote` and shows its use, validation, edit and deactivation seen by checkout, audit rows with before/after, every audit filter, paging, detail, facets). Web +28 (users list/detail flows, audit dialog and filters, coupon form and list, diff and form conversion). Totals: unit 677 (contracts 46, venue-geometry 23, group-seating 22, API 389, web 197), integration 182 (20 files).
4. **Deviations from docs/04 §11:** coupons are never deleted (bookings reference them): "D" of CRUD is `PATCH { status: "INACTIVE" }`; `PATCH /admin/users/{id}` returns the updated user rather than `{ id }`; staff assignment from the user page uses new user-scoped endpoints (`/admin/users/{id}/staff-roles`) alongside the existing venue-scoped ones; `GET /admin/audit-logs` gained more filters, `facets` and `{id}`; `GET /admin/lookups` is new.
5. **Known issues:** the account check adds one indexed query per authenticated request (a short cache with invalidation could be added in Phase 9 with Redis); Socket.IO handshakes still only verify the token signature; a demoted user's web session shows the old role until its next refresh (the API is already correct); the last-admin rule can only trigger in a race through the API (the self rule covers the single-request case), so it is proven by the concurrency test and the unit test.

### Phase 8B report: operations (2026-12-04)

1. **What was implemented?** Running shows and bookings from the admin area.
   - **Shows** (`/admin/shows`): filter by theatre, hall, film, date and status (kept in the URL); seat counts and prices per show; select shows to edit prices in bulk, open sales or close sales. **Schedule shows** (`/admin/shows/new`): film, hall, format, first and last day, several start times, weekdays and optional prices. **Preview** lists every show it would create, in the theatre's time zone, and why any is skipped (clashes with an existing show, overlaps another time of the same request, in the past). **Create** makes the rest in one transaction. A show page has its prices, Open/Close sales, and **Cancel show** with a reason and "Email customers".
   - **Mass refund:** cancelling flips the show to CANCELLED at once. The worker then releases its holds and refunds every confirmed booking in batches, one short transaction per booking: seats freed, tickets void, coupon released, full refund through the existing refund machinery, optional "Cancelled" email. The show page shows progress until it says "refunds done". It is idempotent: a booking is refunded exactly once however often or concurrently the job runs. A payment that completes after the cancellation is refunded, never sold.
   - **Bookings** (`/admin/bookings`): search by reference, email, theatre, show, date and status. The detail page has seats, amounts, payments, refunds, tickets with door scans and a timeline (lifecycle plus audit records with who did what). **Refund booking** (full only) has a reason and an Idempotency-Key.
   - **Live seat monitor** (`/admin/shows/:id/seats`): the customer seat map, live over Socket.IO. Click any seat to see who holds it (until when, booking ref while paying), who booked it (ref linking to the booking) or why it is blocked. Managers block (house seat, broken, other, with a note) and unblock seats. Blocks go through the reservations facade with the engine's locking rules. Held or booked seats are refused, and customers see the change live.
   - **FAKE provider in PostgreSQL:** its payments and refunds live in `fake_provider_payments` / `fake_provider_refunds` behind the same `PaymentProvider` interface, so the worker reconciles and refunds payments the API created (Phase 7 known issue fixed). FAKE is still refused in production.
2. **Endpoints** (all `/api/v1/admin`, staff of the theatre or platform admin; writes need VENUE_MANAGER):
   - **Reads:** `GET operations/options`, `GET shows`, `GET shows/{id}`, `GET shows/{id}/seat-map`, `GET shows/{id}/occupancy`, `GET bookings`, `GET bookings/{id}`.
   - **Writes:** `POST shows/schedule/preview`, `POST shows/schedule`, `PUT shows/prices` (bulk), `POST shows/{id}/close-sales` (new; open-sales also reopens closed sales), `POST shows/{id}/cancel` (now with `{reason, notifyCustomers}`; returns progress; repeating it is harmless), `POST shows/{id}/seats/block`, `POST shows/{id}/seats/unblock`, `POST bookings/{id}/refund`.
   - Every write is audited. The worker writes SYSTEM audit records for each refunded booking and for the cancellation finishing.
3. **Database:** migration `0011_admin_operations` adds `show_seat_blocks`, `show_cancellations`, `fake_provider_payments`, `fake_provider_refunds`, two sequences and two enums. The invariant checker gains two rules: a block record only for a BLOCKED seat, and no CONFIRMED booking on a show whose cancellation finished. Booking event `ADMIN_REFUNDED` (CONFIRMED → REFUND_PENDING).
4. **Tests:**
   - API unit: recurrence (IST, DST elsewhere, clashes) and the state machine.
   - API integration, 40 new: authorization matrix, scheduling and pricing with audit, seat blocking, 25 rounds of block vs hold, cancellation with mass refund run twice concurrently, admin bookings and refund, and FAKE persistence with a real worker process.
   - Web: 38 new.
   - Totals: 672 unit and component tests (contracts 46, venue-geometry 23, group-seating 22, API 385, web 196) and 189 API integration tests.
5. **Known issues:**
   - Partial refunds are not offered: a CONFIRMED booking must stay fully paid (invariant).
   - Without a date filter, the show list hides shows that ended more than a day ago.
   - Seats blocked before 8B (the seed's house seats on old databases) show "No reason was recorded".
   - `show:status_changed` is still not pushed: open customer pages learn of a cancellation on their next action.

### Phase 8 report: admin dashboard (2026-12-04, merged)

1. **What was implemented?** A lazily loaded admin area (`/admin`) for platform admins and theatre staff, built in three parallel parts (8A venues, 8B operations, 8C people and control; their reports are above) on a shared shell. Operators can now run theatres without engineering help: overview of today's shows, occupancy and sales; theatres, halls, seat categories and the layout editor with 2D/3D preview and publishing; scheduling with recurrence, bulk pricing, opening/closing sales, cancelling a show with mass refunds; booking search, detail and refunds; a live seat monitor with seat blocking; users (roles, staff assignments, suspension), the audit log viewer and coupons.
2. **Merge fixes:** live (Socket.IO) connections now check account status like the HTTP guard, so a suspended user cannot join a private hold room with an old token (new realtime integration test); booking links on the admin user page open the admin booking page (new web test). The FAKE payment provider now keeps its state in PostgreSQL, so the worker can reconcile and refund payments created by the API (Phase 7 known issue closed).
3. **Database:** migration `0011_admin_operations` (show cancellations, seat block records, FAKE provider tables; invariant checker extended). Applied to the local database without a reset.
4. **Tests on the merged code:** unit 787 (contracts 46, group-seating 22, venue-geometry 23, API 420, web 276); integration 245 in 27 files, including an authorization matrix for every admin endpoint (anonymous, customer, other-theatre staff, box office, manager, admin) and audit-completeness checks. Lint, typecheck, format and build pass.
5. **Decision recorded:** prices are GST-inclusive with a ₹35.40 booking fee.
6. **Known issues:** the overview's "today" includes finished shows; 403 pages offer a pointless "Try again"; refunds are full only; `show:status_changed` is not pushed to customers; the cancellation job polls every 2 s; no Playwright admin journeys yet (Phase 9).
7. **Next phase:** Phase 9, testing and deployment, after approval.
