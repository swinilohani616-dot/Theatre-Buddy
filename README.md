# Theatre Buddy

_Find your seat. Feel your view. Enjoy the show._

An interactive seat booking platform for cinemas, and later theatres, auditoriums and concert venues. Its main features:

- **Group seating:** automatic recommendations for N people sitting together.
- **Concurrency-safe reservations:** temporary holds with countdowns. PostgreSQL guarantees that a seat is never sold twice.
- **3D seat view:** see the screen from the exact seat before booking, with distance, angle and obstruction metrics.

> Status: **Phases 1–8 are built**, from discovery and seat selection to the 3D view, reservations, payments, tickets and the admin dashboard. Phases 4–8 are awaiting the owner's approval. **Phase 9 (testing and deployment) is in progress**, and a live demo is running. Progress is tracked in [PROJECT_PROGRESS.md](PROJECT_PROGRESS.md).

**Live demo: https://theatre-buddy.vercel.app.** Sign in as `asha@theatrebuddy.test` with password `demo-velvet-seats` to try a booking. Payments there are simulated, so nothing is charged. See [Live demo](#live-demo).

## Getting started

Requirements: Node.js 24+, Docker (running), and pnpm via Corepack.

```sh
corepack enable pnpm        # once; or prefix commands with `corepack pnpm`
pnpm install
cp .env.example .env        # local defaults work as-is
pnpm db:up                  # PostgreSQL 18 on localhost:5433 and Mailpit on :8025
pnpm db:migrate
pnpm db:seed                # real Bengaluru cinemas and films, a week of generated show times
pnpm dev                    # web on http://localhost:5173, API on http://localhost:3000
```

| Command                                              | What it does                                                                                      |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `pnpm dev`                                           | Web (Vite) and API (watch mode) together; the web app proxies `/api` and `/health` to the API     |
| `pnpm test`                                          | Unit and component tests for every package                                                        |
| `pnpm test:integration`                              | API tests against real PostgreSQL (needs `pnpm db:up`); each file uses its own throwaway database |
| `pnpm lint` / `pnpm typecheck` / `pnpm format:check` | Static checks run in CI                                                                           |
| `pnpm build`                                         | Production build of every package                                                                 |
| `pnpm db:generate`                                   | Generate a migration after changing `apps/api/database/schema`                                    |
| `pnpm db:seed`                                       | Load the Bengaluru catalog and demo accounts. Safe to re-run (only adds); refuses in production   |
| `pnpm db:reset --yes`                                | **Deletes everything** in the `DATABASE_URL` database, then migrates and seeds it from scratch    |
| `pnpm catalog:import`                                | Refresh `apps/api/database/seeds/bengaluru-catalog.json` from OpenStreetMap and TMDB (network)    |
| `pnpm auth:keygen`                                   | Generate the `AUTH_JWT_PRIVATE_KEY` required in production                                        |
| `pnpm db:down`                                       | Stop the local containers (data is kept in a Docker volume)                                       |

### Demo accounts (after `pnpm db:seed`)

| Email                       | Role                 |
| --------------------------- | -------------------- |
| `admin@theatrebuddy.test`   | Platform admin       |
| `manager@theatrebuddy.test` | Manager of PVR Nexus |
| `asha@theatrebuddy.test`    | Customer             |

Locally, the password for all three is `demo-velvet-seats` (override with `SEED_DEMO_PASSWORD`).

On the [live demo](#live-demo), only the customer account `asha@theatrebuddy.test` uses that password. The admin and manager passwords there were changed and are not published; ask the project owner if you need staff access.

### Catalog data: what is real

The catalog is **real Bengaluru data** as of 4 Dec 2026. It has 10 cinemas, from PVR Nexus, the Superplex and INOX Mantri Square IMAX to the Gandhinagar single screen Santosh, with 20 of their screens, and the 13 films confirmed showing there. Bengaluru is the only city.

- **Real:** cinema names, addresses and amenities (District listings); positions and screen counts (OpenStreetMap Overpass API); film details and posters (TMDB API, when a token is set; posters are hotlinked from `image.tmdb.org`, never stored); premium formats; seat-class names; researched price bands.
- **Generated or assumed:** show times (no public showtime API exists, and booking sites are not scraped), seat layouts (built from researched seat counts and typical hall shapes) and the per-show price rules. Karnataka's ₹200 ticket cap is stayed by the High Court, so it is not applied.

See [docs/12](docs/12-catalog-data-sources.md) for sources, licences and the sourced-vs-assumed breakdown. The web footer credits OpenStreetMap, and TMDB when its posters are shown.

**Refreshing the data:** set `TMDB_API_READ_TOKEN` in `.env` (optional; an empty value means "not set", and then the researched film list is kept without posters). Then run `pnpm catalog:import`, review the diff of `bengaluru-catalog.json` and commit it. Seeding only reads that snapshot, so it works offline.

**Starting over:** `pnpm db:seed` only adds, so data from older seeds (such as the former fictional demo theatres) stays. To wipe your local database and load the current catalog, run `pnpm db:reset --yes`. It drops all tables in the database named in `DATABASE_URL`, then migrates and seeds. It refuses without `--yes` or when `NODE_ENV=production`.

## Live demo

**https://theatre-buddy.vercel.app** runs this repository's `main` branch. Every push to `main` redeploys it, and other branches get preview deployments.

### What differs from a real deployment

The demo runs with `DEMO_MODE=true`, which a real deployment must never set:

- **Payments are simulated** (`PAYMENT_PROVIDER=FAKE`). At checkout you choose "Pay successfully" or "Decline the card". Anyone can make a free booking, and tickets get real signed QR codes.
- **No emails are sent** (no `SMTP_URL`). Confirmations are logged instead. Tickets are always in **My bookings**.
- **Seat states refresh every 15 seconds** instead of live over WebSockets. Serverless functions don't keep a socket open.
- **Show times are generated** a week ahead when the database is seeded, so they need refreshing weekly (see below).

Without `DEMO_MODE`, production still refuses simulated payments and requires `SMTP_URL`, as before.

### How it is hosted

| Part                 | Where                                                                                     |
| -------------------- | ----------------------------------------------------------------------------------------- |
| Web app (`apps/web`) | Static files on Vercel                                                                    |
| API (`apps/api`)     | One Vercel Function at `/api` and `/health` ([api/index.js](api/index.js)), region `sin1` |
| Database             | Neon Postgres (free plan, Singapore), connected to the Vercel project                     |
| Background jobs      | No worker process; in demo mode the API runs the worker's jobs on demand before requests  |

The function runs the same Nest app as `main.ts`, through [apps/api/src/serverless.ts](apps/api/src/serverless.ts), without the Socket.IO gateway. In demo mode, [apps/api/src/demo-jobs.ts](apps/api/src/demo-jobs.ts) runs the worker's jobs at most every 3 seconds, under the worker's leader lock: confirming paid bookings, releasing expired holds, expiring unpaid bookings and sending confirmations. Build and routing are in [vercel.json](vercel.json).

Configuration is in the Vercel project's environment variables. The signing keys and the webhook secret are stored as sensitive values, which can't be read back. To replace them, generate new keys with `pnpm auth:keygen` and set them again. The Neon integration adds `DATABASE_URL` and `DATABASE_URL_UNPOOLED`; the API uses the unpooled one.

### Refreshing show times on the demo

Seeding only adds data, so it is safe to run against the demo database. It refuses when `NODE_ENV=production`, so run it with development settings and the demo's database URL:

```sh
vercel env pull .env.demo --environment production      # needs access to the Vercel project
pnpm --filter @theatre-buddy/api build
cd apps/api && env -i PATH="$PATH" NODE_ENV=development \
  DATABASE_URL="$(grep '^DATABASE_URL_UNPOOLED=' ../../.env.demo | cut -d= -f2- | tr -d '"')" \
  node dist/database/seed.js
rm ../../.env.demo                                       # it holds the database password
```

## Repository layout

```
apps/web            React SPA (customer site; /admin area from Phase 8)
apps/api            NestJS API, database schema and migrations
api/                Vercel Function entry for the hosted API (live demo)
packages/contracts  API contract shared by web and api (Zod schemas, error codes)
packages/venue-geometry  Hall coordinates, seat generation, layout validation, view metrics
packages/group-seating   Group seat recommendation algorithm (pure, deterministic)
infra/docker        Local PostgreSQL + Mailpit
docs/               Architecture and design documentation
```

## Documentation

|                                                                  |                                                          |
| ---------------------------------------------------------------- | -------------------------------------------------------- |
| [01 Project overview](docs/01-project-overview.md)               | Scope, assumptions, open questions                       |
| [02 System architecture](docs/02-system-architecture.md)         | Modular monolith, modules, realtime, directory structure |
| [03 Database design](docs/03-database-design.md)                 | Schema, ER diagram, seat availability and holds          |
| [04 API specification](docs/04-api-specification.md)             | REST endpoints, errors, WebSocket events                 |
| [05 3D visualization](docs/05-3d-visualization-architecture.md)  | Coordinate system, scene, camera, view metrics           |
| [06 Group seating algorithm](docs/06-group-seating-algorithm.md) | Algorithm, scoring, complexity                           |
| [07 Seat reservation engine](docs/07-seat-reservation-engine.md) | Locking, transactions, state machines, payments          |
| [08 Security and edge cases](docs/08-security-and-edge-cases.md) | Threats, failure handling, risk register                 |
| [09 Development roadmap](docs/09-development-roadmap.md)         | Phases 1–9                                               |
| [10 Technology decisions](docs/10-technology-decisions.md)       | Stack, alternatives, ADRs                                |
| [11 Design system](docs/11-design-system.md)                     | Visual direction, tokens, seat legend, layouts           |
| [12 Catalog data sources](docs/12-catalog-data-sources.md)       | Real Bengaluru data: APIs, licences, sourced vs assumed  |
| [Diagrams](docs/diagrams/)                                       | Standalone Mermaid sources                               |

## Proposed stack (summary)

React, TypeScript, Tailwind CSS and React Three Fiber (one Vite SPA, with a lazy admin area); NestJS on Node.js; PostgreSQL 18 (the single source of truth, which also drives background jobs and realtime fan-out); Socket.IO; Stripe in test mode behind a payment interface; pnpm workspaces. Redis is deferred until scaling out needs it.
