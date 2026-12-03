# Theatre Buddy: Project Progress

_Find your seat. Feel your view. Enjoy the show._

Legend: `[x]` done and verified · `[ ]` pending · `[!]` blocked (reason given)

| Phase                                   | Status                             |
| --------------------------------------- | ---------------------------------- |
| 0. Repository inspection and planning   | ✅ Complete, approved              |
| 1. Project foundation                   | ✅ Complete, approved              |
| 2. Authentication and theatre discovery | ✅ Complete, **awaiting approval** |
| 3. 2D seat selection                    | Pending                            |
| 4. Intelligent group seating            | Pending                            |
| 5. 3D theatre experience                | Pending                            |
| 6. Real-time reservation engine         | Pending                            |
| 7. Payment and tickets                  | Pending                            |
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

## Phase 3: 2D seat selection (pending approval)

- [ ] `packages/venue-geometry`: coordinates, row/seat generation, validation, view metrics
- [ ] Layout tables and publish flow; `show_seats` per show; seeds with real layouts
- [ ] `GET /layouts/{id}`, `GET /shows/{id}/seat-map`
- [ ] Web seat map: SVG to scale, seat states, legend, zoom/pan, keyboard navigation, selection rules, responsive layout
- [ ] Tests and completion report

## Phases 4–9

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
