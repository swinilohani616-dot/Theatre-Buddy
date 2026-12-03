# Theatre Buddy

*Find your seat. Feel your view. Enjoy the show.*

An interactive seat booking platform for cinemas, and later theatres, auditoriums and concert venues. Its main features:

- **Group seating:** automatic recommendations for N people sitting together.
- **Concurrency-safe reservations:** temporary holds with countdowns. PostgreSQL guarantees that a seat is never sold twice.
- **3D seat view:** see the screen from the exact seat before booking, with distance, angle and obstruction metrics.

> Status: **Phase 0 (planning) complete, awaiting approval.** No application code yet. Progress is tracked in [PROJECT_PROGRESS.md](PROJECT_PROGRESS.md).

## Documentation

| | |
|---|---|
| [01 Project overview](docs/01-project-overview.md) | Scope, assumptions, open questions |
| [02 System architecture](docs/02-system-architecture.md) | Modular monolith, modules, realtime, directory structure |
| [03 Database design](docs/03-database-design.md) | Schema, ER diagram, seat availability and holds |
| [04 API specification](docs/04-api-specification.md) | REST endpoints, errors, WebSocket events |
| [05 3D visualization](docs/05-3d-visualization-architecture.md) | Coordinate system, scene, camera, view metrics |
| [06 Group seating algorithm](docs/06-group-seating-algorithm.md) | Algorithm, scoring, complexity |
| [07 Seat reservation engine](docs/07-seat-reservation-engine.md) | Locking, transactions, state machines, payments |
| [08 Security and edge cases](docs/08-security-and-edge-cases.md) | Threats, failure handling, risk register |
| [09 Development roadmap](docs/09-development-roadmap.md) | Phases 1–9 |
| [10 Technology decisions](docs/10-technology-decisions.md) | Stack, alternatives, ADRs |
| [11 Design system](docs/11-design-system.md) | Visual direction, tokens, seat legend, layouts |
| [Diagrams](docs/diagrams/) | Standalone Mermaid sources |

## Proposed stack (summary)

React, TypeScript, Tailwind CSS and React Three Fiber (one Vite SPA, with a lazy admin area); NestJS on Node.js; PostgreSQL 17 (the single source of truth, which also drives background jobs and realtime fan-out); Socket.IO; Stripe in test mode behind a payment interface; pnpm workspaces. Redis is deferred until scaling out needs it.
