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
| 5. 3D theatre experience                | Pending                            |
| 6. Real-time reservation engine         | Pending                            |
| 7. Payment and tickets                  | 7a core done; 7b pending           |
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

## Phase 5: 3D theatre experience (pending approval)

- [ ] React Three Fiber scene generated from the layout (hall, risers, screen, seats, elements, lighting)
- [ ] Orbit and seat-view cameras, transitions, reset, fullscreen, previous/next seat
- [ ] View metrics panel; 2D ↔ 3D selection sync; `?view=` deep link
- [ ] Quality tiers, loading states and WebGL fallback
- [ ] Tests and completion report

## Phase 7a: payments and tickets core (no database)

- [x] Contracts: quote, create booking, booking detail, cancel, payment intent (`clientAction`), payment status, ticket list, ticket verify; error codes `PRICE_CHANGED`, `COUPON_INVALID`, `CANCELLATION_WINDOW_CLOSED`, `PAYMENT_PROVIDER_ERROR`, `WEBHOOK_SIGNATURE_INVALID`
- [x] Pure pricing: subtotal, coupons (percent with cap, flat, minimum order, theatre and movie scope, validity window, usage limits), convenience fee, tax, half-up rounding, per-seat discount shares
- [x] Booking state machine (docs/07 §3.3) with every allowed and forbidden transition tested
- [x] Payment provider interface, FAKE provider (signed webhooks, outcomes, duplicates, out-of-order), Stripe adapter (mocked HTTP and Stripe's webhook test helpers)
- [x] Ticket signer (Ed25519, `kid`, rotation) and QR rendering; `pnpm auth:keygen` prints a ticket key
- [x] Booking confirmation email (escaped, CID QR images) and SMTP sender, tested end to end through Mailpit
- [x] Config: `PAYMENT_PROVIDER`, `STRIPE_*`, `TICKET_*`, `SMTP_URL`, `EMAIL_FROM`

### Remaining for Phase 7b (after Phase 6 merges)

- [ ] Migrations: `bookings`, `booking_seats` (partial unique index), `coupons`, `coupon_redemptions`, `payments`, `payment_webhook_events`, `refunds`, `tickets`, `ticket_scans`
- [ ] `POST /bookings/quote` and `POST /bookings` (checkout transaction, `PRICE_CHANGED`, coupon locking, booking reference generator); `GET /bookings/{id}`; `POST /bookings/{id}/cancel` with a cancellation policy
- [ ] `POST /bookings/{id}/payments`, `GET …/payments/latest`, `POST …/payments/confirm-return`; zero-total bookings skip the provider
- [ ] `POST /payments/webhooks/{provider}` with a raw-body parser, durable inbox, worker processing (§7.3), late payments, duplicate-charge refunds
- [ ] Booking expiry with provider reconciliation (§8.2) and the 5-minute reconciliation job
- [ ] Ticket issuing on confirmation, `GET /bookings/{id}/tickets`, `GET /tickets/{id}/qr.svg`, `POST /tickets/verify` (first scan wins), tickets PDF
- [ ] Confirmation email job (deduplicated per booking), wired to the outbox
- [ ] Checkout UI: summary, payment (Stripe Payment Element or FAKE page), pending, booked
- [ ] End-to-end run in Stripe test mode once keys are available (`stripe listen` for webhooks)

## Phases 6–9

Tasks and test plans for each phase are listed in [docs/09-development-roadmap.md](docs/09-development-roadmap.md). They are copied here as checklists when each phase starts.

## Open decisions (owner input needed)

| #   | Decision                                            | Default if no answer                                                            |
| --- | --------------------------------------------------- | ------------------------------------------------------------------------------- |
| D1  | Payment provider for test mode                      | Stripe test mode + built-in FAKE provider (ADR-015)                             |
| D2  | Launch currency / region (prices, tax display)      | INR, India, with Stripe in test mode (adapter can switch to Razorpay later)     |
| D3  | Guest checkout (book without an account)            | **Off in v1** (the brief asks for login); the schema supports enabling it later |
| D4  | Single operator vs. platform for many cinema chains | Single operator                                                                 |
| D5  | SEO for public theatre/movie pages                  | Not required in v1 (Vite SPA)                                                   |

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
