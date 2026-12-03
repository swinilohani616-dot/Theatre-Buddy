# Theatre Buddy

_Find your seat. Feel your view. Enjoy the show._

An interactive seat booking platform for cinemas, and later theatres, auditoriums and concert venues. Its main features:

- **Group seating:** automatic recommendations for N people sitting together.
- **Concurrency-safe reservations:** temporary holds with countdowns. PostgreSQL guarantees that a seat is never sold twice.
- **3D seat view:** see the screen from the exact seat before booking, with distance, angle and obstruction metrics.

> Status: **Phase 1 (foundation) complete.** Progress is tracked in [PROJECT_PROGRESS.md](PROJECT_PROGRESS.md).

## Getting started

Requirements: Node.js 24+, Docker (running), and pnpm via Corepack.

```sh
corepack enable pnpm        # once; or prefix commands with `corepack pnpm`
pnpm install
cp .env.example .env        # local defaults work as-is
pnpm db:up                  # PostgreSQL 18 on localhost:5433 and Mailpit on :8025
pnpm db:migrate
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
| `pnpm db:down`                                       | Stop the local containers (data is kept in a Docker volume)                                       |

## Repository layout

```
apps/web            React SPA (customer site; /admin area from Phase 8)
apps/api            NestJS API, database schema and migrations
packages/contracts  API contract shared by web and api (Zod schemas, error codes)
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
| [Diagrams](docs/diagrams/)                                       | Standalone Mermaid sources                               |

## Proposed stack (summary)

React, TypeScript, Tailwind CSS and React Three Fiber (one Vite SPA, with a lazy admin area); NestJS on Node.js; PostgreSQL 18 (the single source of truth, which also drives background jobs and realtime fan-out); Socket.IO; Stripe in test mode behind a payment interface; pnpm workspaces. Redis is deferred until scaling out needs it.
