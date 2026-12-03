# 01 — Project Overview

**Theatre Buddy** · _"Find your seat. Feel your view. Enjoy the show."_

> Repository: `Theatre-Buddy` · Status: **Phase 0 complete (architecture baseline v1.1)**. No application code exists yet.

## 1. Repository assessment

| Item                      | Finding                                                 |
| ------------------------- | ------------------------------------------------------- |
| Existing code             | None. Git repository initialised on `main`, no commits. |
| Remote                    | `origin → github.com/swinilohani616-dot/Theatre-Buddy`  |
| Frameworks / dependencies | None installed.                                         |
| Conventions               | None established. This document set defines them.       |

Local toolchain (checked during Phase 0): Node.js 24.21, npm 11.19, Docker 29.9 (**daemon not running**), Homebrew, git 2.50. No local PostgreSQL or Redis; pnpm not yet installed (available through Corepack). Phase 1 runs PostgreSQL in Docker, so the Docker daemon must be running.

Because the project is greenfield, every decision in this documentation set is a _proposal_ that becomes the project convention once accepted. Nothing existing was modified or removed.

## 2. Product summary

An interactive seat booking platform, starting with cinema halls and designed to grow to theatres, auditoriums and concert venues. It solves three problems:

1. **Group booking:** find good seats _together_ for N people, automatically.
2. **Correctness under concurrency:** two people can never end up with the same seat, whatever the timing, retries or network failures.
3. **Seat-view confidence:** before paying, a user can see a realistic 3D view of the screen from the exact seat they picked, with honest metrics (distance, viewing angle, neck angle, obstruction).

## 2a. Terminology

| In the UI            | In code and database     | Meaning                                                                                                                |
| -------------------- | ------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| Theatre              | `venue` (`venues` table) | A physical location (a cinema, auditorium, concert hall). "Venue" in code keeps the model valid for non-cinema venues. |
| Screen / Hall / Audi | `hall`                   | A room inside a theatre with its own seating layout                                                                    |
| Screen (the surface) | `screen` (focal surface) | The projection surface, or a stage for live events                                                                     |
| Movie / Event        | `event`                  | What is being shown or performed                                                                                       |
| Show / Show time     | `show`                   | An event in a hall at a specific time                                                                                  |
| Lock / Hold          | `seat_hold`              | Temporary reservation with a countdown                                                                                 |

## 3. Module map

| Module                         | Purpose                                                                                    | Doc        |
| ------------------------------ | ------------------------------------------------------------------------------------------ | ---------- |
| Identity (auth, users, guests) | Registration, login, sessions, profiles, guest checkout                                    | 02, 04, 08 |
| Venue catalogue                | Venues, halls, layouts, seats, categories                                                  | 03, 04     |
| Shows and pricing              | Events/movies, show times, per-show category prices                                        | 03, 04     |
| Seat map (2D)                  | Render layout + live availability                                                          | 02, 05     |
| Seat view (3D)                 | Auditorium scene, camera at seat, view metrics                                             | 05         |
| Group seating                  | Recommend contiguous / near-contiguous seat sets                                           | 06         |
| Reservation engine             | Holds, expiry, booking state machine, concurrency                                          | 07         |
| Payments                       | Provider abstraction, intents, webhooks, refunds                                           | 04, 07, 08 |
| Ticketing                      | Signed QR tickets, email confirmation                                                      | 04         |
| Admin                          | Theatres, halls, layout editor, shows, pricing, bookings, live monitoring, user management | 04, 09     |
| Design system                  | Dark cinematic UI, tokens, components, seat legend                                         | 11         |
| Realtime                       | Live seat status fan-out over WebSockets                                                   | 02, 04, 07 |

## 4. Guiding principles

1. **The database decides.** Seat availability shown in the UI is a hint. Only a committed PostgreSQL transaction decides who gets a seat.
2. **One geometry, many views.** A seat's physical coordinates (metres) are the single source of truth for the 2D map, the 3D scene, group adjacency and view-quality scores.
3. **Modular monolith first.** One deployable backend with strict internal module boundaries. Extract a service only when a measured need appears (doc 10).
4. **Idempotent everything that touches money.** Every hold, booking and payment operation can be retried safely.
5. **Venue-agnostic core.** "Cinema" is one venue type. Screens are one kind of _focal target_. A stage is another.

## 5. Assumptions (to be confirmed)

These are defaults the design uses. Each is cheap to change now and expensive later.

| #   | Assumption                   | Default used                                                                                                                                                                                                     | Impact if wrong                                                                                                                   |
| --- | ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| A1  | Business model               | **Single operator** (one cinema chain) running many venues, not a multi-tenant marketplace                                                                                                                       | Multi-tenant needs an `organization_id` on venue-scoped tables and tenant-scoped admin roles. The schema leaves room (doc 03 §9). |
| A2  | Currency                     | One currency per venue (`venues.currency`), amounts stored as integer minor units                                                                                                                                | Multi-currency per show would need FX handling                                                                                    |
| A3  | Payment provider             | **Stripe in test mode** for Phase 7 (free test account, no business verification), plus a built-in FAKE provider for automated tests. Razorpay is a drop-in adapter if launching in India.                       | Only the adapter changes                                                                                                          |
| A4  | Seat hold duration           | 8-minute hold, one optional 2-minute extension, 7-minute payment window from checkout, absolute cap 20 minutes (all configurable per venue; doc 07 §2)                                                           | UX tuning only                                                                                                                    |
| A5  | Max seats per booking        | 10 (configurable)                                                                                                                                                                                                | Group algorithm limits                                                                                                            |
| A6  | Guest checkout               | **Off in v1**: booking requires an account (the brief specifies customer and admin accounts). The schema and API already support guest tokens (docs 03, 04, 08), so it can be switched on later without redesign | Enabling it means adding the OTP screens                                                                                          |
| A7  | Scale target (year 1)        | ~50 venues, ~400 halls, ~5k shows/day, peak ~2k concurrent users on one show (blockbuster opening)                                                                                                               | Above ~20k concurrent per show, realtime fan-out needs revisiting (doc 08 §R)                                                     |
| A8  | Hall geometry source         | Entered by admins in a layout editor (dimensions in metres), optionally imported from CSV                                                                                                                        | CAD/BIM import would be a later feature                                                                                           |
| A9  | Taxes and fees               | Tax rate per venue, flat or percentage convenience fee per booking                                                                                                                                               | Complex tax rules need a pricing rules engine                                                                                     |
| A10 | Refund / cancellation policy | Customer cancellation allowed until N hours before show (configurable), refund to original method                                                                                                                | Policy engine if rules multiply                                                                                                   |
| A11 | Seat types                   | Seats only (no general admission / standing zones in v1)                                                                                                                                                         | Standing zones need capacity-based inventory, which the schema anticipates (doc 03 §9)                                            |
| A12 | Languages                    | English UI, i18n-ready strings                                                                                                                                                                                   | —                                                                                                                                 |
| A13 | Imagery and movie data       | Seed data uses **fictional** movies with original or openly licensed artwork (no copyrighted posters). Seed data is labelled as demo data in the UI and code                                                     | A real catalogue would come from a licensed metadata provider (e.g. TMDB with attribution)                                        |
| A14 | Email                        | Development uses Mailpit (local SMTP catcher); a real provider (Resend/SES) is optional and only needed for deployment                                                                                           | —                                                                                                                                 |

## 6. Missing information (questions for the product owner)

1. Which country/region launches first? (Payment provider, tax rules, data residency.)
2. Is this one operator or a platform for many operators? (A1)
3. Do venues have a ticket scanning process at the door? (Decides whether QR verification needs an offline-capable scanner app.)
4. Is loyalty/membership pricing needed in v1?
5. Do venues already have seat plans in a digital format (CSV, DWG, PDF)?
6. Should food & beverage add-ons be part of checkout? (Not designed in v1; the booking line-item model allows it.)
7. Expected mobile share? (Affects the 3D performance budget, doc 05 §9.)

## 7. Out of scope for v1

- Dynamic pricing / surge pricing (pricing table supports it later).
- Seat swaps or transfers between users.
- Native mobile apps (responsive web first; API is mobile-ready).
- Microservices, Kubernetes, multi-region active-active.
- Photogrammetry or photo-realistic hall scans (3D is procedural from geometry; see doc 05).

## 8. Document index

| Doc                                                                        | Contents                                                           |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| [02-system-architecture.md](02-system-architecture.md)                     | Modular monolith, module boundaries, directory structure, diagrams |
| [03-database-design.md](03-database-design.md)                             | Full schema, ER diagram, availability and hold storage             |
| [04-api-specification.md](04-api-specification.md)                         | REST endpoints, errors, WebSocket events                           |
| [05-3d-visualization-architecture.md](05-3d-visualization-architecture.md) | Coordinate system, scene, camera, view metrics                     |
| [06-group-seating-algorithm.md](06-group-seating-algorithm.md)             | Algorithm, scoring, complexity                                     |
| [07-seat-reservation-engine.md](07-seat-reservation-engine.md)             | Holds, transactions, locking, state machines                       |
| [08-security-and-edge-cases.md](08-security-and-edge-cases.md)             | Threats, failure modes, mitigations, risks                         |
| [09-development-roadmap.md](09-development-roadmap.md)                     | Phases 1–9                                                         |
| [10-technology-decisions.md](10-technology-decisions.md)                   | Stack choices, alternatives, ADR log                               |
| [11-design-system.md](11-design-system.md)                                 | Visual direction, tokens, components, seat legend, page inventory  |
| [../PROJECT_PROGRESS.md](../PROJECT_PROGRESS.md)                           | Phase checklist and completion reports                             |
| [diagrams/](diagrams/)                                                     | Standalone Mermaid sources (system, ER)                            |
