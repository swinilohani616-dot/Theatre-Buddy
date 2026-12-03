# 03 — Database Design

PostgreSQL 18. Schema is defined with Drizzle ORM (`apps/api/database/schema/`). Constraints that Drizzle cannot express (exclusion constraints, partial unique indexes, CHECKs, triggers) live in hand-written SQL migrations.

## 1. Conventions

| Convention            | Rule                                                                                                                                                                                            |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Primary keys          | `uuid`, generated as **UUIDv7** by PostgreSQL 18's native `uuidv7()` column default (time-ordered, index-friendly, safe to expose). Append-only logs use `bigint generated always as identity`. |
| Money                 | `bigint` in **minor units** (paise/cents) + `char(3)` ISO currency. Never `float`/`numeric` for money in application code.                                                                      |
| Time                  | `timestamptz` everywhere, stored UTC. Venue `timezone` (IANA) is used only for display and "show date".                                                                                         |
| Lengths               | Physical dimensions in **metres**, `numeric(7,3)` (millimetre precision).                                                                                                                       |
| Enums                 | PostgreSQL enums for stable state machines; lookup tables for anything admins can extend (seat categories).                                                                                     |
| Case-insensitive text | `citext` for emails and coupon codes.                                                                                                                                                           |
| Soft delete           | Only on `users` (`deleted_at`). Catalog entities use `status` (`ACTIVE`/`INACTIVE`) instead, because historical bookings must keep resolving.                                                   |
| Audit columns         | `created_at`, `updated_at` (trigger-maintained) on every mutable table.                                                                                                                         |
| Naming                | `snake_case`, plural table names, FK columns `<entity>_id`.                                                                                                                                     |

Extensions: `citext`, `btree_gist` (for the show-overlap exclusion constraint), `pgcrypto`, `pg_trgm` (typo-tolerant search).

## 2. Entity-relationship diagram

Standalone source: [diagrams/er-diagram.mmd](diagrams/er-diagram.mmd).

```mermaid
erDiagram
    USERS ||--o{ AUTH_IDENTITIES : "has"
    USERS ||--o{ REFRESH_SESSIONS : "has"
    USERS ||--o{ VENUE_STAFF_ROLES : "granted"
    VENUES ||--o{ VENUE_STAFF_ROLES : "scopes"
    CITIES ||--o{ VENUES : "contains"
    VENUES ||--o{ HALLS : "has"
    VENUES ||--o{ SEAT_CATEGORIES : "defines"
    HALLS ||--o{ HALL_LAYOUTS : "versioned as"
    HALL_LAYOUTS ||--|| SCREENS : "has focal surface"
    HALL_LAYOUTS ||--o{ LAYOUT_SECTIONS : "has"
    HALL_LAYOUTS ||--o{ LAYOUT_ELEMENTS : "has"
    LAYOUT_SECTIONS ||--o{ LAYOUT_ROWS : "has"
    LAYOUT_ROWS ||--o{ SEATS : "has"
    SEAT_CATEGORIES ||--o{ SEATS : "classifies"
    EVENTS ||--o{ SHOWS : "scheduled as"
    HALLS ||--o{ SHOWS : "hosts"
    HALL_LAYOUTS ||--o{ SHOWS : "frozen layout"
    SHOWS ||--o{ SHOW_CATEGORY_PRICES : "prices"
    SEAT_CATEGORIES ||--o{ SHOW_CATEGORY_PRICES : "priced"
    SHOWS ||--o{ SHOW_SEATS : "inventory"
    SEATS ||--o{ SHOW_SEATS : "instance of"
    SHOWS ||--o{ SEAT_HOLDS : "has"
    USERS ||--o{ SEAT_HOLDS : "owns"
    SEAT_HOLDS ||--o{ SEAT_HOLD_ITEMS : "contains"
    SEAT_HOLDS ||--o{ SHOW_SEATS : "currently holds"
    SEAT_HOLDS ||--o| BOOKINGS : "converted to"
    USERS ||--o{ BOOKINGS : "makes"
    GUEST_CONTACTS ||--o{ BOOKINGS : "makes"
    SHOWS ||--o{ BOOKINGS : "for"
    BOOKINGS ||--o{ BOOKING_SEATS : "contains"
    SEATS ||--o{ BOOKING_SEATS : "booked as"
    BOOKINGS ||--o{ SHOW_SEATS : "currently owns"
    BOOKINGS ||--o{ PAYMENTS : "paid by"
    PAYMENTS ||--o{ REFUNDS : "refunded by"
    BOOKINGS ||--o{ TICKETS : "issues"
    BOOKING_SEATS ||--|| TICKETS : "one per seat"
    TICKETS ||--o{ TICKET_SCANS : "scanned"
    COUPONS ||--o{ COUPON_REDEMPTIONS : "redeemed"
    BOOKINGS ||--o| COUPON_REDEMPTIONS : "uses"

    USERS {
        uuid id PK
        citext email UK
        varchar phone UK
        text password_hash
        user_role role
        user_status status
    }
    VENUES {
        uuid id PK
        uuid city_id FK
        text slug UK
        venue_type venue_type
        text timezone
        char3 currency
        int hold_ttl_seconds
    }
    HALLS {
        uuid id PK
        uuid venue_id FK
        text name
        uuid active_layout_id FK
    }
    HALL_LAYOUTS {
        uuid id PK
        uuid hall_id FK
        int version
        layout_status status
        numeric width_m
        numeric depth_m
        numeric height_m
    }
    SCREENS {
        uuid id PK
        uuid layout_id FK,UK
        focal_kind kind
        numeric width_m
        numeric height_m
        numeric bottom_elevation_m
        numeric curvature_radius_m
    }
    SEATS {
        uuid id PK
        uuid layout_id FK
        uuid row_id FK
        uuid category_id FK
        text display_label
        int seat_index_in_row
        int segment_no
        numeric x_m
        numeric y_m
        numeric z_m
        numeric eye_height_m
        smallint view_score
    }
    SHOWS {
        uuid id PK
        uuid event_id FK
        uuid hall_id FK
        uuid layout_id FK
        timestamptz starts_at
        timestamptz ends_at
        show_status status
        bigint availability_version
    }
    SHOW_SEATS {
        uuid show_id PK,FK
        uuid seat_id PK,FK
        seat_status status
        uuid hold_id FK
        timestamptz held_until
        uuid booking_id FK
    }
    SEAT_HOLDS {
        uuid id PK
        uuid show_id FK
        text owner_key
        hold_status status
        timestamptz expires_at
        text idempotency_key
    }
    BOOKINGS {
        uuid id PK
        text booking_ref UK
        uuid show_id FK
        uuid hold_id FK,UK
        booking_status status
        bigint total_minor
        timestamptz payment_deadline
    }
    BOOKING_SEATS {
        uuid id PK
        uuid booking_id FK
        uuid show_id FK
        uuid seat_id FK
        bigint price_minor
        booking_seat_status status
    }
    PAYMENTS {
        uuid id PK
        uuid booking_id FK
        payment_provider provider
        text provider_payment_id UK
        bigint amount_minor
        payment_status status
    }
    TICKETS {
        uuid id PK
        uuid booking_seat_id FK,UK
        text ticket_code UK
        ticket_status status
    }
```

## 3. Identity tables

### `users`

| Column                               | Type                                                     | Constraints                                    |
| ------------------------------------ | -------------------------------------------------------- | ---------------------------------------------- |
| id                                   | uuid                                                     | PK                                             |
| email                                | citext                                                   | NOT NULL, UNIQUE                               |
| phone                                | varchar(20)                                              | UNIQUE, E.164 format CHECK                     |
| password_hash                        | text                                                     | NULL (null for social-only accounts); argon2id |
| full_name                            | varchar(120)                                             | NOT NULL                                       |
| role                                 | `user_role` enum (`CUSTOMER`, `STAFF`, `PLATFORM_ADMIN`) | NOT NULL default `CUSTOMER`                    |
| status                               | `user_status` enum (`ACTIVE`, `SUSPENDED`, `DELETED`)    | NOT NULL default `ACTIVE`                      |
| email_verified_at                    | timestamptz                                              |                                                |
| last_login_at                        | timestamptz                                              |                                                |
| created_at / updated_at / deleted_at | timestamptz                                              |                                                |

### `auth_identities` (social login)

`id uuid PK`, `user_id uuid FK→users ON DELETE CASCADE`, `provider varchar(30)`, `provider_subject text`, `created_at`. **UNIQUE** `(provider, provider_subject)`. Index `(user_id)`.

### `refresh_sessions`

| Column         | Type                     | Notes                                                              |
| -------------- | ------------------------ | ------------------------------------------------------------------ |
| id             | uuid PK                  |                                                                    |
| user_id        | uuid FK→users            | index                                                              |
| family_id      | uuid                     | rotation family; reuse of a rotated token revokes the whole family |
| token_hash     | char(64)                 | UNIQUE, SHA-256 of the opaque token                                |
| user_agent, ip | text, inet               |                                                                    |
| expires_at     | timestamptz              |                                                                    |
| revoked_at     | timestamptz              |                                                                    |
| replaced_by_id | uuid FK→refresh_sessions |                                                                    |

Indexes: `(user_id)`, `(family_id)`.

### `guest_contacts`

`id uuid PK`, `email citext NOT NULL`, `phone varchar(20)`, `verified_at timestamptz`, `created_at`. Index `(email)`. A guest becomes linked to a `users` row if they later register with the same verified email (bookings are re-parented by a background job).

### `venue_staff_roles` (the "Admins" entity)

Admins are **users with roles**, not a separate table. A separate `admins` table would duplicate credentials, sessions and password reset flows, and would fail to model a person who is both a customer and a box-office employee.

| Column     | Type                                                         | Constraints         |
| ---------- | ------------------------------------------------------------ | ------------------- |
| id         | uuid                                                         | PK                  |
| user_id    | uuid                                                         | FK→users, NOT NULL  |
| venue_id   | uuid                                                         | FK→venues, NOT NULL |
| role       | `staff_role` enum (`VENUE_MANAGER`, `BOX_OFFICE`, `SCANNER`) |                     |
| granted_by | uuid                                                         | FK→users            |
| created_at | timestamptz                                                  |                     |

**UNIQUE** `(user_id, venue_id, role)`. Index `(venue_id)`. `PLATFORM_ADMIN` (users.role) has access to all venues.

## 4. Catalog and layout tables

### `cities`

`id uuid PK`, `name varchar(100)`, `region varchar(100)`, `country_code char(2)`, `timezone text`. **UNIQUE** `(country_code, region, name)`.

### `venues`

| Column                                    | Type                                                              | Constraints                                                                   |
| ----------------------------------------- | ----------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| id                                        | uuid                                                              | PK                                                                            |
| city_id                                   | uuid                                                              | FK→cities, NOT NULL                                                           |
| name                                      | varchar(150)                                                      | NOT NULL                                                                      |
| slug                                      | varchar(160)                                                      | UNIQUE                                                                        |
| venue_type                                | enum (`CINEMA`, `THEATRE`, `AUDITORIUM`, `CONCERT_HALL`, `OTHER`) |                                                                               |
| address_line1, address_line2, postal_code | text                                                              |                                                                               |
| latitude, longitude                       | numeric(9,6)                                                      | CHECK ranges                                                                  |
| timezone                                  | text                                                              | NOT NULL (IANA)                                                               |
| currency                                  | char(3)                                                           | NOT NULL                                                                      |
| tax_rate_bps                              | int                                                               | CHECK 0..10000 (basis points)                                                 |
| convenience_fee_minor                     | bigint                                                            | default 0                                                                     |
| hold_ttl_seconds                          | int                                                               | default 480, CHECK 120..1800                                                  |
| status                                    | enum (`DRAFT`, `ACTIVE`, `INACTIVE`)                              |                                                                               |
| amenities                                 | text[]                                                            | e.g. `RECLINERS`, `DOLBY_ATMOS`, `WHEELCHAIR_ACCESS`, `PARKING`, `FOOD_COURT` |
| image_url                                 | text                                                              | Original or licensed imagery only                                             |
| search_vector                             | tsvector                                                          | GENERATED from name, address, city (weighted) STORED                          |

Indexes: `(city_id, status)`, GIN `(search_vector)`, GIN `(name gin_trgm_ops)`, GIN `(amenities)`.

### `halls`

`id uuid PK`, `venue_id uuid FK→venues`, `name varchar(80)`, `status`, `active_layout_id uuid FK→hall_layouts NULL` (DEFERRABLE INITIALLY DEFERRED because of the circular reference), timestamps. **UNIQUE** `(venue_id, name)`.

### `hall_layouts` (versioned, immutable once published)

| Column                     | Type                                    | Constraints                                                     |
| -------------------------- | --------------------------------------- | --------------------------------------------------------------- |
| id                         | uuid                                    | PK                                                              |
| hall_id                    | uuid                                    | FK→halls                                                        |
| version                    | int                                     | **UNIQUE** `(hall_id, version)`                                 |
| status                     | enum (`DRAFT`, `PUBLISHED`, `ARCHIVED`) |                                                                 |
| width_m, depth_m, height_m | numeric(7,3)                            | CHECK > 0                                                       |
| floor_profile              | jsonb                                   | optional rake profile used to derive row elevations             |
| geometry_hash              | char(64)                                | hash of all seat/element geometry, used for 3D asset cache keys |
| published_at               | timestamptz                             |                                                                 |
| created_by                 | uuid                                    | FK→users                                                        |

**Why versioned:** a show sells a specific physical arrangement. If an admin edits the layout (removes a row for a wheelchair bay) after tickets are sold, those tickets must still point to valid seats. Published layouts are immutable; edits create a new `DRAFT` version. A trigger rejects updates to `seats`/`layout_*` rows whose layout is `PUBLISHED`.

### `screens` (focal surface)

| Column             | Type                                             | Notes                                                       |
| ------------------ | ------------------------------------------------ | ----------------------------------------------------------- |
| id                 | uuid PK                                          |                                                             |
| layout_id          | uuid FK→hall_layouts, UNIQUE                     | one focal surface per layout in v1                          |
| kind               | enum (`SCREEN`, `STAGE`)                         | a theatre stage is modelled as a focal rectangle with depth |
| screen_type        | enum (`FLAT`, `CURVED`, `IMAX`, `DOME`, `STAGE`) |                                                             |
| width_m, height_m  | numeric(7,3)                                     | visible image area                                          |
| bottom_elevation_m | numeric(6,3)                                     | from floor at the origin                                    |
| center_x_m         | numeric(7,3)                                     | default 0                                                   |
| plane_z_m          | numeric(7,3)                                     | default 0 (screen plane defines the origin, doc 05)         |
| curvature_radius_m | numeric(7,3)                                     | NULL for flat                                               |
| stage_depth_m      | numeric(6,3)                                     | STAGE only                                                  |

### `layout_sections`

`id uuid PK`, `layout_id FK`, `code varchar(20)`, `name varchar(60)` ("Balcony", "Recliner Lounge"), `floor_level smallint` (0 main floor, 1 balcony), `sort_order int`. **UNIQUE** `(layout_id, code)`.

### `layout_rows`

`id uuid PK`, `layout_id FK`, `section_id FK→layout_sections`, `label varchar(5)` ("A"), `sort_order int` (front = 0), `floor_elevation_m numeric(6,3)`, `z_m numeric(7,3)` (row centreline depth), `curve_radius_m numeric(7,3) NULL`. **UNIQUE** `(section_id, label)`. Index `(layout_id)`.

### `seat_categories`

`id uuid PK`, `venue_id FK→venues`, `code varchar(30)` (`REGULAR`, `PREMIUM`, `RECLINER`), `name`, `color_hex char(7)`, `amenities jsonb`, `sort_order`. **UNIQUE** `(venue_id, code)`.

### `seats`

| Column            | Type                                                                                              | Constraints / notes                                                                    |
| ----------------- | ------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| id                | uuid                                                                                              | PK                                                                                     |
| layout_id         | uuid                                                                                              | FK→hall_layouts, NOT NULL                                                              |
| section_id        | uuid                                                                                              | FK→layout_sections                                                                     |
| row_id            | uuid                                                                                              | FK→layout_rows                                                                         |
| category_id       | uuid                                                                                              | FK→seat_categories                                                                     |
| seat_number       | varchar(6)                                                                                        | "7"                                                                                    |
| display_label     | varchar(12)                                                                                       | "F7"; **UNIQUE** `(layout_id, display_label)`                                          |
| seat_index_in_row | int                                                                                               | left→right order as seen _facing the screen_; **UNIQUE** `(row_id, seat_index_in_row)` |
| segment_no        | smallint                                                                                          | contiguous block id within a row; changes across an aisle                              |
| x_m, y_m, z_m     | numeric(7,3)                                                                                      | seat **floor** position, hall coordinates (doc 05 §2)                                  |
| rotation_y_deg    | numeric(6,2)                                                                                      | seat facing (curved rows)                                                              |
| width_m, depth_m  | numeric(5,3)                                                                                      | CHECK > 0                                                                              |
| eye_height_m      | numeric(4,3)                                                                                      | seated eye height above seat floor; default 1.15, recliner ≈ 1.00                      |
| seat_type         | enum (`STANDARD`, `RECLINER`, `WHEELCHAIR_SPACE`, `COMPANION`, `LOVESEAT_LEFT`, `LOVESEAT_RIGHT`) |                                                                                        |
| accessibility     | jsonb                                                                                             | e.g. `{"stepFree":true,"hearingLoop":true}`                                            |
| is_sellable       | boolean                                                                                           | false for permanently blocked seats (e.g. under projector)                             |
| view_score        | smallint                                                                                          | 0–100, precomputed at publish (doc 05 §7)                                              |
| view_metrics      | jsonb                                                                                             | distance, horizontal/vertical angles, obstruction flags                                |

Indexes: `(layout_id)`, `(row_id, seat_index_in_row)` (via unique).
Validation (application + publish-time check): no two seats overlap (axis-aligned footprint test), all seats within hall bounds, all seats in front of the screen plane (`z_m > plane_z_m + 1.5`).

### `layout_elements`

`id uuid PK`, `layout_id FK`, `element_type` enum (`AISLE`, `PILLAR`, `WALL`, `STAIRS`, `EXIT`, `RAILING`, `BALCONY_EDGE`, `SPEAKER`, `PROJECTOR_BOOTH`, `CONTROL_DESK`), `shape jsonb` (`{"box":{"x":..,"y":..,"z":..,"w":..,"h":..,"d":..,"rotY":..}}`), `blocks_view boolean`. Index `(layout_id)`. Elements with `blocks_view = true` take part in obstruction analysis.

## 5. Events and shows

### `events`

`id uuid PK`, `event_type` enum (`MOVIE`, `PLAY`, `CONCERT`, `OTHER`), `title`, `slug UNIQUE`, `duration_minutes int`, `language`, `certification varchar(10)`, `genres text[]`, `poster_url`, `synopsis`, `status`, `search_vector tsvector` (GENERATED from title + synopsis). Index `(status)`, GIN on `genres`, GIN on `search_vector`, GIN `(title gin_trgm_ops)`.

### `shows`

| Column                        | Type                                                                    | Constraints                                                   |
| ----------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------- |
| id                            | uuid                                                                    | PK                                                            |
| event_id                      | uuid                                                                    | FK→events                                                     |
| hall_id                       | uuid                                                                    | FK→halls                                                      |
| layout_id                     | uuid                                                                    | FK→hall_layouts (**frozen** at scheduling; must be PUBLISHED) |
| starts_at, ends_at            | timestamptz                                                             | CHECK `ends_at > starts_at`                                   |
| sales_open_at, sales_close_at | timestamptz                                                             |                                                               |
| format                        | varchar(20)                                                             | `2D`, `3D`, `IMAX`                                            |
| status                        | enum (`SCHEDULED`, `ON_SALE`, `SALES_CLOSED`, `CANCELLED`, `COMPLETED`) |                                                               |
| availability_version          | bigint                                                                  | default 0; bumped on every seat state change                  |
| hold_ttl_seconds              | int                                                                     | NULL = use venue default                                      |

Constraints and indexes:

```sql
-- No two live shows overlap in the same hall (including a 15-minute turnaround buffer)
ALTER TABLE shows ADD CONSTRAINT shows_no_overlap
  EXCLUDE USING gist (
    hall_id WITH =,
    tstzrange(starts_at, ends_at + interval '15 minutes') WITH &&
  ) WHERE (status <> 'CANCELLED');

CREATE INDEX shows_hall_start_idx  ON shows (hall_id, starts_at);
CREATE INDEX shows_event_start_idx ON shows (event_id, starts_at) WHERE status = 'ON_SALE';
```

### `show_category_prices`

`show_id FK`, `category_id FK`, `price_minor bigint CHECK (price_minor >= 0)`, `currency char(3)`. **PK** `(show_id, category_id)`. Every category used by the show's layout must have a price before the show can move to `ON_SALE` (checked by the transition use case).

## 6. Reservation tables: how availability and locks are stored

### Design choice: materialised per-show seat inventory

When a show is scheduled, one `show_seats` row is created per sellable seat in its layout. **Each row is the single, lockable record of who owns that seat for that show.**

Alternatives considered:

| Option                                                                              | Why rejected                                                                                                                                                                                                                                                                                                                       |
| ----------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Derive availability as `seats − booking_seats − active locks` with no per-show rows | There is nothing to row-lock for an available seat. Preventing two inserts into a `seat_locks` table needs a unique constraint, but "unique among _non-expired_ locks" cannot be a partial index (`now()` is not immutable). Expired locks would have to be deleted before a new lock could be taken, which reintroduces the race. |
| Redis `SET NX PX` locks + PostgreSQL bookings                                       | Two systems of record. Redis failover can lose locks; the booking write and the lock are not atomic. You still need DB constraints, so Redis adds failure modes without removing any.                                                                                                                                              |
| Advisory locks                                                                      | Session-scoped and invisible in data. Hard to observe or sweep.                                                                                                                                                                                                                                                                    |
| **Materialised `show_seats` + row locks + conditional updates** ✔                   | Every seat has a row to lock; expiry is a column comparison; state is queryable; one ACID transaction covers hold, booking and version bump.                                                                                                                                                                                       |

### `show_seats`

| Column      | Type                                                          | Constraints                                                            |
| ----------- | ------------------------------------------------------------- | ---------------------------------------------------------------------- |
| show_id     | uuid                                                          | FK→shows ON DELETE CASCADE                                             |
| seat_id     | uuid                                                          | FK→seats                                                               |
| category_id | uuid                                                          | denormalised from seats (for pricing and group queries without a join) |
| status      | enum `seat_status` (`AVAILABLE`, `HELD`, `BOOKED`, `BLOCKED`) | NOT NULL                                                               |
| hold_id     | uuid                                                          | FK→seat_holds, NULL                                                    |
| held_until  | timestamptz                                                   | NULL                                                                   |
| booking_id  | uuid                                                          | FK→bookings, NULL                                                      |
| updated_at  | timestamptz                                                   |                                                                        |

```sql
PRIMARY KEY (show_id, seat_id)

-- State integrity: impossible combinations cannot be stored
CHECK ( (status = 'HELD')   = (hold_id IS NOT NULL AND held_until IS NOT NULL) )
CHECK ( (status = 'BOOKED') = (booking_id IS NOT NULL) )

-- Sweeper index: finds expired holds without scanning
CREATE INDEX show_seats_expiry_idx ON show_seats (held_until) WHERE status = 'HELD';
CREATE INDEX show_seats_hold_idx   ON show_seats (hold_id)    WHERE hold_id IS NOT NULL;

ALTER TABLE show_seats SET (fillfactor = 80);  -- room for HOT updates on hot rows
```

**Logical availability rule** (used by every read and every acquire):

```
seat is available  ⇔  status = 'AVAILABLE'
                     OR (status = 'HELD' AND held_until <= now())
```

An expired hold is _already_ available even before the sweeper cleans it up. Correctness never depends on the sweeper running on time.

**Volume:** ~5k shows/day × ~250 seats ≈ 1.25M rows/day. Rows are kept only from scheduling until 7 days after the show ends (sales window ~30 days), so the table stays at roughly 45M narrow rows. A retention job deletes old rows in batches; `booking_seats` keeps the permanent record. If volume grows 10×, partition `show_seats` by show date (doc 10, ADR-007).

### `seat_holds`

| Column                  | Type                                                                          | Constraints / notes                                               |
| ----------------------- | ----------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| id                      | uuid                                                                          | PK                                                                |
| show_id                 | uuid                                                                          | FK→shows                                                          |
| user_id                 | uuid                                                                          | FK→users, NULL                                                    |
| guest_session_id        | uuid                                                                          | NULL (guest token subject)                                        |
| owner_key               | text                                                                          | GENERATED: `coalesce('u:'                                         |     | user_id, 'g:' |     | guest_session_id)` STORED |
| status                  | enum `hold_status` (`ACTIVE`, `CHECKOUT`, `CONVERTED`, `RELEASED`, `EXPIRED`) |                                                                   |
| seat_count              | smallint                                                                      | CHECK 1..max                                                      |
| expires_at              | timestamptz                                                                   | NOT NULL                                                          |
| extensions_used         | smallint                                                                      | default 0                                                         |
| idempotency_key         | varchar(64)                                                                   | NOT NULL                                                          |
| release_reason          | varchar(30)                                                                   | `USER`, `EXPIRED`, `REPLACED`, `PAYMENT_FAILED`, `SHOW_CANCELLED` |
| created_at, released_at | timestamptz                                                                   |                                                                   |

```sql
CHECK (num_nonnulls(user_id, guest_session_id) = 1)
UNIQUE (owner_key, idempotency_key)                       -- safe retries of POST /holds
CREATE UNIQUE INDEX one_live_hold_per_owner_per_show
  ON seat_holds (show_id, owner_key) WHERE status IN ('ACTIVE','CHECKOUT');
CREATE INDEX seat_holds_expiry_idx ON seat_holds (expires_at) WHERE status IN ('ACTIVE','CHECKOUT');
```

The one-live-hold rule stops a single user (or bot) from hoarding seats across many tabs. Changing a selection _replaces_ the hold atomically (doc 07 §5).

### `seat_hold_items`

`hold_id FK→seat_holds`, `show_id`, `seat_id`. **PK** `(hold_id, seat_id)`. An immutable record of what the hold covered. It survives release (unlike `show_seats.hold_id`) and is used for late-payment recovery and audit.

### `bookings`

| Column                                                            | Type                                                                                                                   | Constraints / notes                                           |
| ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| id                                                                | uuid                                                                                                                   | PK                                                            |
| booking_ref                                                       | varchar(12)                                                                                                            | UNIQUE, human-friendly (Crockford base32, no ambiguous chars) |
| show_id                                                           | uuid                                                                                                                   | FK→shows                                                      |
| hold_id                                                           | uuid                                                                                                                   | FK→seat_holds, **UNIQUE** (a hold converts at most once)      |
| user_id / guest_contact_id                                        | uuid                                                                                                                   | exactly one, CHECK `num_nonnulls(...) = 1`                    |
| status                                                            | enum `booking_status` (`PENDING_PAYMENT`, `CONFIRMED`, `EXPIRED`, `FAILED`, `CANCELLED`, `REFUND_PENDING`, `REFUNDED`) |                                                               |
| subtotal_minor, discount_minor, fee_minor, tax_minor, total_minor | bigint                                                                                                                 | CHECK `total = subtotal − discount + fee + tax`, all ≥ 0      |
| currency                                                          | char(3)                                                                                                                |                                                               |
| coupon_id                                                         | uuid                                                                                                                   | FK→coupons NULL                                               |
| payment_deadline                                                  | timestamptz                                                                                                            |                                                               |
| confirmed_at, cancelled_at                                        | timestamptz                                                                                                            |                                                               |
| version                                                           | int                                                                                                                    | optimistic concurrency for state transitions                  |

Indexes: `(user_id, created_at DESC)`, `(guest_contact_id)`, `(show_id, status)`, `(payment_deadline) WHERE status = 'PENDING_PAYMENT'`.

### `booking_seats`

| Column      | Type                        | Notes                                            |
| ----------- | --------------------------- | ------------------------------------------------ |
| id          | uuid PK                     |                                                  |
| booking_id  | uuid FK→bookings            |                                                  |
| show_id     | uuid                        |                                                  |
| seat_id     | uuid FK→seats               |                                                  |
| category_id | uuid                        | snapshot                                         |
| seat_label  | varchar(12)                 | snapshot ("F7"), so tickets render without joins |
| price_minor | bigint                      | snapshot of price at checkout                    |
| status      | enum (`ACTIVE`, `RELEASED`) |                                                  |

```sql
-- Last line of defence: a seat can belong to at most one live booking per show,
-- even if every application-level check were bypassed.
CREATE UNIQUE INDEX booking_seats_one_active
  ON booking_seats (show_id, seat_id) WHERE status = 'ACTIVE';
CREATE INDEX booking_seats_booking_idx ON booking_seats (booking_id);
```

### `coupons` and `coupon_redemptions`

`coupons`: `id`, `code citext UNIQUE`, `discount_type` (`PERCENT`, `FLAT`), `discount_value int`, `max_discount_minor`, `min_order_minor`, `valid_from`, `valid_until`, `usage_limit_total`, `usage_limit_per_user`, `venue_id NULL`, `event_id NULL`, `redeemed_count int`, `status`. CHECK `valid_until > valid_from`.

`coupon_redemptions`: `id`, `coupon_id FK`, `booking_id FK UNIQUE`, `owner_key text`, `status` (`RESERVED`, `REDEEMED`, `RELEASED`). Index `(coupon_id, owner_key)`. Usage limits are enforced with `SELECT ... FOR UPDATE` on the coupon row inside the checkout transaction.

## 7. Payment tables

### `payments`

| Column                        | Type                                                                                                                    | Constraints                                  |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| id                            | uuid                                                                                                                    | PK                                           |
| booking_id                    | uuid                                                                                                                    | FK→bookings; index                           |
| provider                      | enum (`STRIPE`, `RAZORPAY`, `FAKE`)                                                                                     |                                              |
| provider_payment_id           | text                                                                                                                    | **UNIQUE** `(provider, provider_payment_id)` |
| amount_minor                  | bigint                                                                                                                  | CHECK > 0                                    |
| currency                      | char(3)                                                                                                                 |                                              |
| status                        | enum (`CREATED`, `REQUIRES_ACTION`, `PROCESSING`, `SUCCEEDED`, `FAILED`, `CANCELLED`, `REFUNDED`, `PARTIALLY_REFUNDED`) |                                              |
| idempotency_key               | varchar(64)                                                                                                             | UNIQUE (sent to the provider too)            |
| failure_code, failure_message | text                                                                                                                    |                                              |
| succeeded_at                  | timestamptz                                                                                                             |                                              |

A booking may have several payment attempts (retry after a card decline). More than one `SUCCEEDED` row for one booking is a **duplicate charge**: it is detected, alerted and auto-refunded, not prevented by a constraint (we must record money that really moved).

### `payment_webhook_events`

`id`, `provider`, `provider_event_id`, `event_type`, `payload jsonb`, `received_at`, `processed_at`, `processing_error`, `attempts`. **UNIQUE** `(provider, provider_event_id)`: this one constraint is what makes duplicate webhooks harmless.

### `refunds`

`id`, `payment_id FK`, `booking_id FK`, `amount_minor`, `reason` enum (`CUSTOMER_CANCEL`, `SHOW_CANCELLED`, `LATE_PAYMENT_NO_SEATS`, `DUPLICATE_PAYMENT`, `ADMIN`), `provider_refund_id UNIQUE`, `idempotency_key UNIQUE`, `status`, timestamps.

## 8. Ticketing and platform tables

### `tickets`

`id`, `booking_id FK`, `booking_seat_id FK UNIQUE`, `ticket_code varchar(16) UNIQUE`, `signing_key_id varchar(16)`, `status` (`VALID`, `VOID`, `USED`), `issued_at`, `used_at`. The QR encodes a signed compact token, not a database ID alone (doc 08 §11).

### `ticket_scans`

`id bigint identity`, `ticket_id FK`, `scanned_by FK→users`, `device_id`, `result` (`ACCEPTED`, `ALREADY_USED`, `VOID`, `WRONG_SHOW`, `BAD_SIGNATURE`), `scanned_at`. Index `(ticket_id)`.

### `outbox_events`

`id bigint identity PK`, `aggregate_type`, `aggregate_id uuid`, `event_type`, `payload jsonb`, `created_at`, `published_at NULL`, `attempts int`. Index `(id) WHERE published_at IS NULL`. Trigger issues `pg_notify('outbox', '')` on insert.

### `idempotency_keys`

`owner_key text`, `key varchar(64)`, `request_hash char(64)`, `status` (`IN_PROGRESS`, `COMPLETED`), `response_status int`, `response_body jsonb`, `created_at`, `expires_at`. **PK** `(owner_key, key)`. Same key + different `request_hash` → `422 IDEMPOTENCY_KEY_REUSED`.

### `audit_logs`

`id bigint identity`, `actor_user_id`, `actor_type` (`USER`, `SYSTEM`, `WEBHOOK`), `action`, `entity_type`, `entity_id`, `before jsonb`, `after jsonb`, `request_id`, `ip inet`, `created_at`. Indexes `(entity_type, entity_id)`, `(actor_user_id, created_at)`. Every admin mutation and every booking state change is audited.

### `notification_log`

`id`, `channel` (`EMAIL`, `SMS`), `template`, `recipient_hash`, `booking_id`, `status`, `provider_message_id`, `created_at`. Unique `(booking_id, template)` for transactional emails, so a confirmation email is sent once.

## 9. Normalisation notes and deliberate denormalisation

The schema is in 3NF, with these deliberate exceptions:

| Denormalised value                        | Why                                                                                |
| ----------------------------------------- | ---------------------------------------------------------------------------------- |
| `show_seats.category_id`                  | Group search and pricing read the whole seat map of a show without joining `seats` |
| `booking_seats.price_minor`, `seat_label` | **Historical snapshot.** Prices and labels can change; a receipt must not          |
| `shows.availability_version`              | Monotonic counter for realtime gap detection; cheaper than `max()` over events     |
| `seats.view_score`, `view_metrics`        | Derived from geometry at publish time; expensive to compute per request            |

**Future extension points:** `organization_id` on venues for multi-tenancy (A1); a `capacity_zones` table plus `zone_inventory` rows for general-admission standing areas (A11); `show_seat_price_overrides` for per-seat dynamic pricing.

## 10. Expired lock handling (summary; full detail in doc 07)

1. **Reads** treat `HELD AND held_until <= now()` as available.
2. **Acquire** uses a conditional update that only succeeds on logically available rows, with the row locked, so an expired hold is overwritten atomically by the new owner.
3. **Sweeper** (worker, every 15 s) releases expired holds in batches using `FOR UPDATE SKIP LOCKED`, re-checking `held_until <= now()` _in the UPDATE predicate_. A concurrent extension that commits first makes the sweeper's predicate false, so nothing is released wrongly.
4. **Only the database clock** (`now()`) is used for expiry decisions. Application server clocks are never compared against `held_until`.
5. Holds in `CHECKOUT` with a payment `PROCESSING` are **not** swept until the provider has been asked for the payment state (reconciliation), avoiding release of seats that are about to be paid for.

## 11. Implementation notes (Phase 2)

- Migrations `0003` and `0004` add `refresh_sessions` (with `rotated_at`, `replaced_by_id`, `revoked_at`, `revoke_reason`), the `users.failed_login_count` / `locked_until` lockout columns, `venue_staff_roles`, and the catalog tables (`cities`, `venues`, `halls`, `seat_categories`, `events`, `shows`, `show_category_prices`).
- `halls.formats` (`show_format[]`) records which formats a hall can project; a show's format must be one of them.
- The hall-overlap rule uses an `IMMUTABLE` helper, `show_hall_occupancy(starts_at, ends_at)`, because `timestamptz + interval` is only `STABLE` in general (day and month intervals depend on the session time zone) and PostgreSQL rejects it in an exclusion constraint. A fixed 15-minute interval is time-zone independent, so the function is genuinely immutable.
- `venues.search_vector` and `events.search_vector` are generated `tsvector` columns (`simple` configuration, so names in any language are indexed without stemming), with GIN indexes plus trigram indexes on `venues.name` and `events.title`.
- `shows.layout_id` is deliberately absent until Phase 3 introduces seat layouts.

## 12. Implementation notes (Phase 3)

- Migrations `0005`–`0006` add `hall_layouts` (with the original `spec` as JSONB, `geometry_hash`, `seat_count`), `screens`, `layout_sections`, `layout_rows`, `seats` (with `view_score` and `view_metrics`), `layout_elements`, `show_seats`, `halls.active_layout_id` and `shows.layout_id`.
- **Dimensions** use `double precision` rather than `numeric(7,3)`: far more than millimetre accuracy, and simpler to work with in application code.
- **Immutability:** triggers reject any insert, update or delete of seats, rows, sections, elements or screens of a layout that is not `DRAFT`, and any change to a published layout's geometry columns (SQLSTATE `55000`). Tested at the database level.
- **`show_seats`:** created when sales open, one row per sellable seat. `hold_id` and `booking_id` exist with their consistency CHECKs, but their foreign keys arrive with the `seat_holds` (Phase 6) and `bookings` (Phase 7) tables. `fillfactor = 80`.

## 13. Implementation notes (Phase 7b)

- Migrations `0009_bookings_payments_tickets` (generated) and `0010_booking_triggers_and_invariants` (hand-written: `updated_at` triggers and the extended invariant checker) add `bookings`, `booking_seats` (partial unique index `booking_seats_one_active`), `coupons`, `coupon_redemptions`, `payments`, `payment_webhook_events` (UNIQUE `(provider, provider_event_id)`), `refunds`, `tickets`, `ticket_scans`, `notification_log` (UNIQUE `(booking_id, template)`), and the `show_seats.booking_id → bookings` foreign key.
- `bookings.user_id` is NOT NULL and there is no `guest_contact_id` (guest checkout is off, D3); the booking keeps `contact_email`/`contact_phone`. Extra columns: `expired_at`, `updated_at`; CHECKs on the total identity, non-negative amounts, discount ≤ subtotal, the reference alphabet and `confirmed_at` for CONFIRMED bookings.
- `coupons.discount_value` is basis points for PERCENT (1–10,000) and minor units for FLAT; limits are positive when set; `redeemed_count` counts REDEEMED redemptions only.
- `booking_seats` also snapshots `category_name` and `discount_minor` (the seat's share of the discount).
- `payments.status_at` records the provider time of the last applied status (out-of-order events); `payment_webhook_events` also stores our normalised `event`, plus `next_attempt_at` and `locked_until` for leased processing; `refunds` gained `currency`, `failure_message`, `attempts`, `next_attempt_at` and the `SUBMITTED` state.
- `tickets` stores `show_id` and `signing_key_id`, not the QR token (it is re-signed from the row); `ticket_scans.ticket_id` is NULL for unverifiable codes and the row has `show_id`.
- `notification_log` doubles as the email queue (`status`, `attempts`, `next_attempt_at`, `locked_until`, `last_error`, `sent_at`).
