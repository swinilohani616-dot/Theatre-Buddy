# Theatre Buddy

_Find your seat. Feel your view. Enjoy the show._

An interactive seat booking platform for cinemas, and later theatres, auditoriums and concert venues. Its main features:

- **Group seating:** automatic recommendations for N people sitting together.
- **Concurrency-safe reservations:** temporary holds with countdowns. PostgreSQL guarantees that a seat is never sold twice.
- **3D seat view:** see the screen from the exact seat before booking, with distance, angle and obstruction metrics.

> Status: **Phase 4 (intelligent group seating) complete.** Progress is tracked in [PROJECT_PROGRESS.md](PROJECT_PROGRESS.md).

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

The password for all three is `demo-velvet-seats` (override with `SEED_DEMO_PASSWORD`). These accounts exist only in your local database.

### Catalog data: what is real

The catalog is **real Bengaluru data** as of 4 Dec 2026. It has 10 cinemas, from PVR Nexus, the Superplex and INOX Mantri Square IMAX to the Gandhinagar single screen Santosh, with 20 of their screens, and the 13 films confirmed showing there. Bengaluru is the only city.

- **Real:** cinema names, addresses and amenities (District listings); positions and screen counts (OpenStreetMap Overpass API); film details and posters (TMDB API, when a token is set; posters are hotlinked from `image.tmdb.org`, never stored); premium formats; seat-class names; researched price bands.
- **Generated or assumed:** show times (no public showtime API exists, and booking sites are not scraped), seat layouts (built from researched seat counts and typical hall shapes) and the per-show price rules. Karnataka's ₹200 ticket cap is stayed by the High Court, so it is not applied.

See [docs/12](docs/12-catalog-data-sources.md) for sources, licences and the sourced-vs-assumed breakdown. The web footer credits OpenStreetMap, and TMDB when its posters are shown.

**Refreshing the data:** set `TMDB_API_READ_TOKEN` in `.env` (optional; an empty value means "not set", and then the researched film list is kept without posters). Then run `pnpm catalog:import`, review the diff of `bengaluru-catalog.json` and commit it. Seeding only reads that snapshot, so it works offline.

**Starting over:** `pnpm db:seed` only adds, so data from older seeds (such as the former fictional demo theatres) stays. To wipe your local database and load the current catalog, run `pnpm db:reset --yes`. It drops all tables in the database named in `DATABASE_URL`, then migrates and seeds. It refuses without `--yes` or when `NODE_ENV=production`.

## Repository layout

```
apps/web            React SPA (customer site; /admin area from Phase 8)
apps/api            NestJS API, database schema and migrations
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
