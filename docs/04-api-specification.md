# 04 — API Specification

Base URL: `/api/v1`. JSON over HTTPS. Request and response schemas are defined once as Zod schemas in `packages/contracts` and are the source for an OpenAPI 3.1 document generated at build time (`/api/v1/openapi.json`, served in non-production at `/docs`).

## 1. Conventions

| Topic         | Rule                                                                                                                                                   |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Auth header   | `Authorization: Bearer <accessToken>` (user JWT, 15 min) or `Bearer <guestToken>` (guest JWT, 2 h, scope `guest`)                                      |
| Refresh token | `HttpOnly; Secure; SameSite=Strict` cookie `rt`, path `/api/v1/auth`                                                                                   |
| Idempotency   | `Idempotency-Key: <uuid>` **required** on `POST /holds`, `POST /bookings`, `POST /bookings/{id}/payments`, `POST /bookings/{id}/cancel`, admin refunds |
| IDs           | UUIDv7 strings                                                                                                                                         |
| Money         | `{ "amountMinor": 45000, "currency": "INR" }`                                                                                                          |
| Time          | ISO-8601 UTC (`2026-12-20T14:30:00Z`); venue `timezone` included where display matters                                                                 |
| Pagination    | Cursor based: `?limit=20&cursor=<opaque>` → `{ "items": [...], "nextCursor": "..." \| null }`                                                          |
| Versioning    | URL major version; additive changes only within `v1`                                                                                                   |
| Rate limits   | Per IP and per owner. `429` with `Retry-After`. Holds: 10/min per owner; auth: 5/min per IP+email                                                      |

Auth levels used below: **Public**, **User** (registered), **Owner** (User or Guest who owns the resource), **Staff(venue)** (staff role on that venue, or platform admin), **Admin** (platform admin).

## 2. Error format

`application/problem+json` (RFC 9457) with a stable `code`:

```json
{
  "type": "https://theatrebuddy.app/errors/seat-unavailable",
  "title": "One or more seats are no longer available",
  "status": 409,
  "code": "SEAT_UNAVAILABLE",
  "detail": "Seats F7, F8 were taken by another customer.",
  "requestId": "01JF2Y6S7Q...",
  "meta": { "unavailableSeatIds": ["...", "..."], "availabilityVersion": 131 }
}
```

### Common error codes

| HTTP | code                                                                        | When                                                                  |
| ---- | --------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| 400  | `VALIDATION_FAILED`                                                         | Schema validation failed; `meta.fields` lists field errors            |
| 401  | `UNAUTHENTICATED` / `TOKEN_EXPIRED`                                         | Missing or invalid token                                              |
| 403  | `FORBIDDEN`                                                                 | Authenticated but not allowed (e.g. another user's booking)           |
| 404  | `NOT_FOUND`                                                                 | Also used instead of 403 for resources the caller must not know exist |
| 409  | `SEAT_UNAVAILABLE`                                                          | Seat taken / held by someone else                                     |
| 409  | `HOLD_EXPIRED`                                                              | Hold no longer valid                                                  |
| 409  | `HOLD_LIMIT_REACHED`                                                        | Owner already has a live hold on this show (use replace)              |
| 409  | `INVALID_STATE_TRANSITION`                                                  | e.g. paying for a cancelled booking                                   |
| 409  | `IDEMPOTENCY_IN_PROGRESS`                                                   | Same key still processing                                             |
| 410  | `SHOW_NOT_ON_SALE`                                                          | Sales closed or show cancelled                                        |
| 422  | `IDEMPOTENCY_KEY_REUSED`                                                    | Same key, different payload                                           |
| 422  | `SEATS_NOT_IN_SHOW`, `TOO_MANY_SEATS`, `COUPON_INVALID`, `ORPHAN_SEAT_RULE` | Business rule violations                                              |
| 429  | `RATE_LIMITED`                                                              |                                                                       |
| 502  | `PAYMENT_PROVIDER_ERROR`                                                    | Provider failed; safe to retry with same key                          |
| 500  | `INTERNAL`                                                                  | Unexpected; includes `requestId` only                                 |

## 3. Authentication

| Method | URL                     | Auth   | Purpose                                |
| ------ | ----------------------- | ------ | -------------------------------------- |
| POST   | `/auth/register`        | Public | Create account                         |
| POST   | `/auth/login`           | Public | Email + password login                 |
| POST   | `/auth/refresh`         | Cookie | Rotate refresh token, new access token |
| POST   | `/auth/logout`          | User   | Revoke current session family          |
| POST   | `/auth/guest/otp`       | Public | Send OTP to guest email/phone          |
| POST   | `/auth/guest/verify`    | Public | Verify OTP, receive guest token        |
| POST   | `/auth/password/forgot` | Public | Always 202 (no account enumeration)    |
| POST   | `/auth/password/reset`  | Public | Reset with emailed token               |
| GET    | `/me`                   | User   | Profile                                |
| PATCH  | `/me`                   | User   | Update name/phone                      |
| GET    | `/me/bookings`          | User   | Booking history (cursor)               |

**POST /auth/register**

```json
// request
{ "email": "a@b.com", "password": "≥10 chars", "fullName": "Asha Rao", "phone": "+919800000000" }
// 201
{ "user": { "id": "...", "email": "a@b.com", "fullName": "Asha Rao", "role": "CUSTOMER" },
  "accessToken": "eyJ...", "expiresIn": 900 }      // + Set-Cookie: rt=...
```

Errors: `400 VALIDATION_FAILED`, `409 EMAIL_TAKEN`, `429`.

**POST /auth/login** → same response as register. Errors: `401 INVALID_CREDENTIALS` (same message for unknown email and wrong password), `423 ACCOUNT_LOCKED` after repeated failures.

**POST /auth/refresh** → `200 { accessToken, expiresIn }`. Errors: `401 REFRESH_INVALID`. Reuse of a rotated token revokes the family → `401 SESSION_REVOKED`.

**POST /auth/guest/verify**

```json
// request
{ "email": "g@x.com", "otp": "482913" }
// 200
{ "guestToken": "eyJ...", "expiresIn": 7200, "guestContactId": "..." }
```

Errors: `400 OTP_INVALID`, `429`.

## 4. Discovery

| Method | URL                                                                       | Auth   | Purpose                                                                                                                                |
| ------ | ------------------------------------------------------------------------- | ------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/cities`                                                                 | Public | Cities with active venues                                                                                                              |
| GET    | `/venues?cityId=&q=&amenities=&eventId=&date=&near=lat,lng&sort=&cursor=` | Public | Theatre search and filters (text, city, amenities such as recliners or wheelchair access, "showing this movie on this date", distance) |
| GET    | `/venues/{venueId}`                                                       | Public | Venue detail + halls                                                                                                                   |
| GET    | `/events?cityId=&date=&type=&language=&genre=&format=&q=&cursor=`         | Public | Now showing / upcoming, with filters                                                                                                   |
| GET    | `/search?q=&cityId=`                                                      | Public | Combined quick search (theatres + movies/events), top 5 each, for the header search box                                                |
| GET    | `/events/{eventId}`                                                       | Public | Event detail                                                                                                                           |
| GET    | `/events/{eventId}/shows?cityId=&date=`                                   | Public | Shows grouped by venue                                                                                                                 |
| GET    | `/shows/{showId}`                                                         | Public | Show detail: event, venue, hall, prices, sales window                                                                                  |

Search is PostgreSQL full-text (`tsvector` columns on `venues.name`/address and `events.title`, GIN-indexed) plus `pg_trgm` for typo tolerance. No separate search engine is needed at this scale (doc 10 §4).

**GET /venues** → 200

```json
{
  "items": [
    {
      "id": "...",
      "slug": "galaxy-central",
      "name": "Galaxy Central",
      "city": "Pune",
      "address": "...",
      "location": { "lat": 18.52, "lng": 73.85 },
      "distanceKm": 3.4,
      "amenities": ["RECLINERS", "DOLBY_ATMOS", "WHEELCHAIR_ACCESS"],
      "halls": [{ "id": "...", "name": "Audi 3", "capacity": 220, "formats": ["2D", "IMAX"] }],
      "priceFrom": { "amountMinor": 18000, "currency": "INR" },
      "imageUrl": "..."
    }
  ],
  "nextCursor": null
}
```

**GET /shows/{showId}** → 200

```json
{
  "id": "...",
  "status": "ON_SALE",
  "startsAt": "2026-12-20T14:30:00Z",
  "endsAt": "2026-12-20T17:05:00Z",
  "venue": { "id": "...", "name": "Galaxy Central", "timezone": "Asia/Kolkata" },
  "hall": { "id": "...", "name": "Audi 3" },
  "event": { "id": "...", "title": "...", "durationMinutes": 155, "certification": "UA" },
  "layoutId": "...",
  "layoutGeometryHash": "9f2c...",
  "prices": [
    {
      "categoryId": "...",
      "code": "PREMIUM",
      "name": "Premium",
      "price": { "amountMinor": 35000, "currency": "INR" }
    }
  ],
  "maxSeatsPerBooking": 10,
  "holdTtlSeconds": 480
}
```

Errors: `404`.

## 5. Layouts and seat availability

| Method | URL                                            | Auth   | Purpose                                                                                                                   |
| ------ | ---------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/layouts/{layoutId}`                          | Public | Static geometry: sections, rows, seats, elements, screen. **Immutable**, cached `max-age=31536000, immutable` keyed by id |
| GET    | `/shows/{showId}/seat-map`                     | Public | Dynamic seat states + version (small payload)                                                                             |
| GET    | `/shows/{showId}/seat-map/delta?sinceVersion=` | Public | Changes since a version (falls back to full map if too old)                                                               |
| GET    | `/layouts/{layoutId}/seats/{seatId}/view`      | Public | View metrics for one seat (distance, angles, obstruction, score)                                                          |

Splitting **static geometry** (large, cacheable forever) from **dynamic state** (small, changes constantly) keeps the hot endpoint cheap.

**GET /layouts/{layoutId}** → 200 (abridged)

```json
{
  "id": "...",
  "version": 4,
  "units": "m",
  "hall": { "widthM": 18.0, "depthM": 24.0, "heightM": 9.0 },
  "screen": {
    "kind": "SCREEN",
    "type": "FLAT",
    "widthM": 14.0,
    "heightM": 5.8,
    "bottomElevationM": 1.2,
    "centerXM": 0,
    "planeZM": 0,
    "curvatureRadiusM": null
  },
  "sections": [{ "id": "...", "code": "MAIN", "name": "Main", "floorLevel": 0 }],
  "rows": [
    {
      "id": "...",
      "sectionId": "...",
      "label": "A",
      "sortOrder": 0,
      "floorElevationM": 0.0,
      "zM": 4.5
    }
  ],
  "seats": [
    {
      "id": "...",
      "rowId": "...",
      "label": "A1",
      "indexInRow": 0,
      "segment": 0,
      "categoryId": "...",
      "type": "STANDARD",
      "position": { "x": -6.3, "y": 0.0, "z": 4.5 },
      "rotationYDeg": 0,
      "widthM": 0.55,
      "eyeHeightM": 1.15,
      "accessibility": {},
      "viewScore": 61
    }
  ],
  "elements": [
    {
      "type": "PILLAR",
      "box": { "x": -8, "y": 0, "z": 12, "w": 0.6, "h": 9, "d": 0.6, "rotY": 0 },
      "blocksView": true
    }
  ]
}
```

**GET /shows/{showId}/seat-map** → 200, `Cache-Control: no-store`

```json
{
  "showId": "...",
  "layoutId": "...",
  "version": 131,
  "serverTime": "2026-12-20T13:02:11Z",
  "seats": [
    ["<seatId>", "A"],
    ["<seatId>", "H"],
    ["<seatId>", "B"]
  ],
  "myHold": { "holdId": "...", "seatIds": ["..."], "expiresAt": "..." }
}
```

States are compact codes: `A` available, `H` held by someone else, `B` booked, `X` blocked, `M` held by me. Expired holds are returned as `A`. `myHold` is present only when an Owner token is sent.

## 6. Group seat recommendations

| Method | URL                                     | Auth   | Purpose                                                  |
| ------ | --------------------------------------- | ------ | -------------------------------------------------------- |
| POST   | `/shows/{showId}/group-recommendations` | Public | Ranked seat sets for N people (read-only, does not hold) |

```json
// request
{
  "groupSize": 5,
  "categoryIds": ["..."],                  // optional filter
  "maxPricePerSeatMinor": 40000,           // optional
  "allowSplit": true,                      // allow 2-block split if no contiguous block exists
  "accessibility": { "wheelchairSpaces": 1 },
  "preference": "BEST_VIEW",               // BEST_VIEW | LOWEST_PRICE | BALANCED
  "limit": 5
}
// 200
{
  "availabilityVersion": 131,
  "recommendations": [
    {
      "rank": 1, "score": 0.91, "kind": "CONTIGUOUS",
      "seatIds": ["...","...","...","...","..."], "labels": ["G9","G10","G11","G12","G13"],
      "blocks": [ { "rowLabel": "G", "fromLabel": "G9", "toLabel": "G13" } ],
      "total": { "amountMinor": 175000, "currency": "INR" },
      "reasons": ["Centre of row", "Ideal viewing distance", "Same category"]
    }
  ],
  "fallbackUsed": false
}
```

Errors: `410 SHOW_NOT_ON_SALE`, `422 TOO_MANY_SEATS`, `200` with empty list and `"fallbackUsed": true` when nothing fits.

## 7. Seat holds (locking)

| Method | URL                      | Auth  | Purpose                                                                                       |
| ------ | ------------------------ | ----- | --------------------------------------------------------------------------------------------- |
| POST   | `/shows/{showId}/holds`  | Owner | Atomically hold a set of seats (all-or-nothing)                                               |
| GET    | `/holds/{holdId}`        | Owner | Hold status + remaining time                                                                  |
| PUT    | `/holds/{holdId}/seats`  | Owner | Replace the seat set atomically (keep seats in both sets, release the rest, acquire new ones) |
| POST   | `/holds/{holdId}/extend` | Owner | One-time extension (only when `extensionsUsed < max`)                                         |
| DELETE | `/holds/{holdId}`        | Owner | Release immediately                                                                           |

Browsing anonymously is allowed. **Holding requires an Owner token**: a user token or a guest token. A guest token can be issued in "unverified" mode for holding (bound to a device session); OTP verification is required before checkout. This keeps the hold-first UX while making every hold attributable and rate-limitable.

**POST /shows/{showId}/holds** (header `Idempotency-Key`)

```json
// request
{ "seatIds": ["...", "..."], "expectedVersion": 131 }   // expectedVersion is advisory only
// 201
{
  "holdId": "...", "status": "ACTIVE", "showId": "...",
  "seatIds": ["...", "..."], "expiresAt": "2026-12-20T13:10:11Z",
  "serverTime": "2026-12-20T13:02:11Z", "availabilityVersion": 132,
  "extensionsRemaining": 1
}
```

Errors:

- `409 SEAT_UNAVAILABLE` with `meta.unavailableSeatIds` (none of the seats are held: all-or-nothing)
- `409 HOLD_LIMIT_REACHED` with `meta.existingHoldId`
- `422 SEATS_NOT_IN_SHOW`, `422 TOO_MANY_SEATS`, `422 ORPHAN_SEAT_RULE` (if the venue enforces "don't leave single gaps")
- `410 SHOW_NOT_ON_SALE`

**PUT /holds/{holdId}/seats** `{ "seatIds": [...] }` → 200 same shape as create. Atomic: on conflict, the old hold is unchanged.

**POST /holds/{holdId}/extend** → 200 `{ expiresAt, extensionsRemaining }`. Errors: `409 HOLD_EXPIRED`, `409 EXTENSION_LIMIT`.

**DELETE /holds/{holdId}** → 204 (idempotent; deleting a released hold is also 204).

## 8. Bookings and checkout

| Method | URL                            | Auth                 | Purpose                                                       |
| ------ | ------------------------------ | -------------------- | ------------------------------------------------------------- |
| POST   | `/bookings/quote`              | Owner                | Price a hold (with optional coupon) without creating anything |
| POST   | `/bookings`                    | Owner (verified)     | Convert a hold into a `PENDING_PAYMENT` booking               |
| GET    | `/bookings/{bookingId}`        | Owner / Staff(venue) | Booking detail and status                                     |
| POST   | `/bookings/{bookingId}/cancel` | Owner                | Customer cancellation (policy-checked) → refund               |
| GET    | `/bookings/lookup?ref=&email=` | Public + OTP         | Guest retrieval (sends OTP; returns guest token on verify)    |

**POST /bookings/quote**

```json
// request
{ "holdId": "...", "couponCode": "WEEKEND10" }
// 200
{
  "lines": [ { "seatId": "...", "label": "G9", "category": "PREMIUM", "price": { "amountMinor": 35000, "currency": "INR" } } ],
  "subtotal": { "amountMinor": 175000, "currency": "INR" },
  "discount": { "amountMinor": 17500, "currency": "INR" },
  "fees":     { "amountMinor": 5000, "currency": "INR" },
  "tax":      { "amountMinor": 29250, "currency": "INR" },
  "total":    { "amountMinor": 191750, "currency": "INR" },
  "coupon": { "code": "WEEKEND10", "applied": true }
}
```

Worked example (5 Premium seats at ₹350, `WEEKEND10` = 10 % off, ₹50 convenience fee, 18 % tax): subtotal 175,000 − discount 17,500 = 157,500; + fee 5,000 = 162,500; tax 18 % of 162,500 = 29,250 (tax is charged on subtotal − discount + fee: the convenience fee is taxable); total 157,500 + 5,000 + 29,250 = **191,750** (₹1,917.50). All amounts are integer minor units; each percentage is rounded half up once (docs/07 §13).

**POST /bookings** (header `Idempotency-Key`)

```json
// request
{ "holdId": "...", "couponCode": "WEEKEND10", "quotedTotalMinor": 191750, "contact": { "email": "a@b.com" } }
// 201
{
  "bookingId": "...", "bookingRef": "TB7K3M9Q", "status": "PENDING_PAYMENT",
  "total": { "amountMinor": 191750, "currency": "INR" },
  "paymentDeadline": "2026-12-20T13:12:11Z"
}
```

The server **recomputes** the price; if it differs from `quotedTotalMinor` it returns `409 PRICE_CHANGED` with the new quote. The client never sends prices that are trusted.
Errors: `409 HOLD_EXPIRED`, `409 PRICE_CHANGED`, `422 COUPON_INVALID`, `403 GUEST_NOT_VERIFIED`.

**GET /bookings/{bookingId}** → 200

```json
{
  "bookingId": "...",
  "bookingRef": "TB7K3M9Q",
  "status": "CONFIRMED",
  "show": {
    "id": "...",
    "startsAt": "...",
    "eventTitle": "...",
    "venueName": "...",
    "hallName": "Audi 3"
  },
  "seats": [
    { "label": "G9", "category": "PREMIUM", "price": { "amountMinor": 35000, "currency": "INR" } }
  ],
  "total": { "amountMinor": 191750, "currency": "INR" },
  "payment": { "status": "SUCCEEDED", "provider": "RAZORPAY" },
  "tickets": [{ "ticketId": "...", "seatLabel": "G9", "status": "VALID" }]
}
```

Errors: `404` (also for bookings owned by someone else).

**POST /bookings/{bookingId}/cancel** → 202 `{ "status": "REFUND_PENDING", "refund": { "amountMinor": ..., "currency": "INR" } }`. Errors: `409 CANCELLATION_WINDOW_CLOSED`, `409 INVALID_STATE_TRANSITION`.

## 9. Payments

| Method | URL                                             | Auth               | Purpose                                                                                                              |
| ------ | ----------------------------------------------- | ------------------ | -------------------------------------------------------------------------------------------------------------------- |
| POST   | `/bookings/{bookingId}/payments`                | Owner              | Create a payment intent with the configured provider                                                                 |
| GET    | `/bookings/{bookingId}/payments/latest`         | Owner              | Status for the pending screen                                                                                        |
| POST   | `/payments/webhooks/{provider}`                 | Provider signature | Provider events (raw body; signature verified)                                                                       |
| POST   | `/bookings/{bookingId}/payments/confirm-return` | Owner              | Client "I returned from provider" signal: triggers a provider status check; **never** confirms the booking by itself |

**POST /bookings/{bookingId}/payments** (header `Idempotency-Key`)

```json
// 201
{
  "paymentId": "...",
  "provider": "RAZORPAY",
  "status": "CREATED",
  "clientAction": {
    "type": "SDK_CHECKOUT", // or REDIRECT
    "providerOrderId": "order_Nx...",
    "publicKey": "rzp_live_...",
    "redirectUrl": null
  },
  "amount": { "amountMinor": 191750, "currency": "INR" }
}
```

Side effect: the hold moves to `CHECKOUT` and `held_until` is extended to `paymentDeadline` (doc 07 §6).
Errors: `409 HOLD_EXPIRED`, `409 INVALID_STATE_TRANSITION`, `502 PAYMENT_PROVIDER_ERROR`.

**POST /payments/webhooks/{provider}** → always `200` once the event is durably stored (even if duplicate). `400` only for bad signatures. Processing is asynchronous (doc 07 §7).

## 10. Tickets

| Method | URL                                 | Auth                  | Purpose                         |
| ------ | ----------------------------------- | --------------------- | ------------------------------- |
| GET    | `/bookings/{bookingId}/tickets`     | Owner                 | Ticket list with QR payloads    |
| GET    | `/tickets/{ticketId}/qr.svg`        | Owner                 | QR image                        |
| GET    | `/bookings/{bookingId}/tickets.pdf` | Owner                 | PDF with all tickets            |
| POST   | `/tickets/verify`                   | Staff(venue, SCANNER) | Validate and mark a ticket used |

**POST /tickets/verify**

```json
// request
{ "qr": "v1.eyJ0...signature", "showId": "...", "deviceId": "gate-2" }
// 200
{ "result": "ACCEPTED", "seatLabel": "G9", "bookingRef": "TB7K3M9Q", "scannedAt": "..." }
```

`result` may also be `ALREADY_USED` (with first scan time), `VOID`, `WRONG_SHOW`, `BAD_SIGNATURE`. These are 200 responses because the scanner must display them.

## 11. Admin API (`/admin/...`)

All admin endpoints need **Staff(venue)** for venue-scoped resources or **Admin** for global ones. Every mutation is audited.

| Method        | URL                                                      | Role                  | Purpose                                                                                                                                                                      |
| ------------- | -------------------------------------------------------- | --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| POST / PATCH  | `/admin/cities`, `/admin/cities/{id}`                    | Admin                 | Manage cities                                                                                                                                                                |
| POST          | `/admin/venues`                                          | Admin                 | Create venue                                                                                                                                                                 |
| PATCH         | `/admin/venues/{venueId}`                                | Staff(VENUE_MANAGER)  | Update venue settings (TTL, fees, tax)                                                                                                                                       |
| POST / DELETE | `/admin/venues/{venueId}/staff`                          | Admin / VENUE_MANAGER | Grant/revoke staff roles                                                                                                                                                     |
| POST / PATCH  | `/admin/venues/{venueId}/halls`, `/admin/halls/{hallId}` | VENUE_MANAGER         | Manage halls                                                                                                                                                                 |
| CRUD          | `/admin/venues/{venueId}/seat-categories`                | VENUE_MANAGER         | Seat categories                                                                                                                                                              |
| POST          | `/admin/halls/{hallId}/layouts`                          | VENUE_MANAGER         | New draft layout (empty, or cloned from a version)                                                                                                                           |
| PUT           | `/admin/layouts/{layoutId}`                              | VENUE_MANAGER         | Save full draft (sections, rows, seats, elements, screen). Only `DRAFT`                                                                                                      |
| POST          | `/admin/layouts/{layoutId}/generate-rows`                | VENUE_MANAGER         | Server-side row generator (count, spacing, rake, curve) for the editor                                                                                                       |
| POST          | `/admin/layouts/{layoutId}/validate`                     | VENUE_MANAGER         | Geometry validation report (overlaps, bounds, sightlines)                                                                                                                    |
| POST          | `/admin/layouts/{layoutId}/publish`                      | VENUE_MANAGER         | Validate, compute view metrics, freeze, set as hall's active layout                                                                                                          |
| POST / PATCH  | `/admin/events`, `/admin/events/{id}`                    | Admin                 | Movies / events                                                                                                                                                              |
| POST          | `/admin/shows`                                           | VENUE_MANAGER         | Schedule show(s); body may contain a recurrence (bulk)                                                                                                                       |
| PATCH         | `/admin/shows/{showId}`                                  | VENUE_MANAGER         | Edit times (only before sales open), sales window                                                                                                                            |
| PUT           | `/admin/shows/{showId}/prices`                           | VENUE_MANAGER         | Category prices                                                                                                                                                              |
| POST          | `/admin/shows/{showId}/open-sales`                       | VENUE_MANAGER         | Transition to `ON_SALE` (requires all prices)                                                                                                                                |
| POST          | `/admin/shows/{showId}/cancel`                           | VENUE_MANAGER         | Cancel show → release holds, refund all bookings                                                                                                                             |
| POST          | `/admin/shows/{showId}/seats/block`                      | VENUE_MANAGER         | Block/unblock seats (house seats, broken seats); same locking rules as holds                                                                                                 |
| GET           | `/admin/shows/{showId}/occupancy`                        | Staff(venue)          | Counts by state/category + live seat map                                                                                                                                     |
| GET           | `/admin/bookings?showId=&ref=&email=&status=`            | Staff(venue)          | Search bookings                                                                                                                                                              |
| POST          | `/admin/bookings/{bookingId}/refund`                     | VENUE_MANAGER         | Full/partial refund (Idempotency-Key)                                                                                                                                        |
| CRUD          | `/admin/coupons`                                         | Admin                 | Coupons                                                                                                                                                                      |
| GET           | `/admin/users?q=&role=&status=&cursor=`                  | Admin                 | Search users                                                                                                                                                                 |
| GET           | `/admin/users/{userId}`                                  | Admin                 | User detail with staff roles and booking summary                                                                                                                             |
| PATCH         | `/admin/users/{userId}`                                  | Admin                 | Change `role` or `status` (`ACTIVE`/`SUSPENDED`); suspending revokes all sessions. An admin cannot demote or suspend themself, and the last platform admin cannot be demoted |
| GET           | `/admin/users/{userId}/bookings`                         | Admin                 | User's bookings                                                                                                                                                              |
| GET           | `/admin/audit-logs?entityType=&entityId=`                | Admin                 | Audit trail                                                                                                                                                                  |
| GET           | `/admin/reports/sales?venueId=&from=&to=`                | Staff(venue)          | Sales summary                                                                                                                                                                |

**Example: POST /admin/shows**

```json
// request
{
  "eventId": "...", "hallId": "...",
  "startsAt": "2026-12-20T14:30:00Z",
  "recurrence": { "until": "2026-12-27", "daysOfWeek": [1,2,3,4,5,6,7] },
  "format": "2D",
  "prices": [ { "categoryId": "...", "amountMinor": 25000 } ]
}
// 201
{ "created": [ { "showId": "...", "startsAt": "..." } ], "skipped": [ { "startsAt": "...", "reason": "HALL_OVERLAP" } ] }
```

Errors: `409 HALL_OVERLAP` (from the exclusion constraint), `422 LAYOUT_NOT_PUBLISHED`.

## 12. WebSocket (Socket.IO) contract

Namespace: `/live`. Connection auth: `auth: { token }` (optional; anonymous allowed for public rooms). Event payload types live in `packages/contracts/src/realtime.ts`.

### Client → server

| Event              | Payload                     | Ack                                       | Purpose                                                                                                  |
| ------------------ | --------------------------- | ----------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `show:subscribe`   | `{ showId, knownVersion? }` | `{ ok, currentVersion, resync: boolean }` | Join `show:{id}`. `resync=true` tells the client its version is stale and it should refetch the snapshot |
| `show:unsubscribe` | `{ showId }`                | `{ ok }`                                  | Leave room                                                                                               |
| `hold:subscribe`   | `{ holdId }`                | `{ ok }`                                  | Private room; server checks ownership                                                                    |
| `ping`             | `{ t }`                     | `{ t, serverTime }`                       | Clock offset estimation for countdowns                                                                   |

Holds are **not** created over WebSocket. Mutations go through REST, where idempotency, validation, rate limiting and HTTP semantics already exist.

### Server → client

| Event                    | Room                     | Payload                                                                                     |
| ------------------------ | ------------------------ | ------------------------------------------------------------------------------------------- |
| `seat:status_changed`    | `show:{id}`              | `{ showId, version, changes: [[seatId, "A"\|"H"\|"B"\|"X"], ...] }`                         |
| `show:resync_required`   | `show:{id}`              | `{ showId, version }` (sent after bulk operations such as admin block or show cancellation) |
| `show:status_changed`    | `show:{id}`              | `{ showId, status }` (e.g. `SALES_CLOSED`, `CANCELLED`)                                     |
| `hold:expiring`          | `hold:{id}`              | `{ holdId, expiresAt, secondsLeft: 60 }`                                                    |
| `hold:expired`           | `hold:{id}`              | `{ holdId, releasedSeatIds }`                                                               |
| `booking:status_changed` | `hold:{id}`, `user:{id}` | `{ bookingId, status }` (`CONFIRMED`, `FAILED`, `EXPIRED`)                                  |

Delivery semantics: **at-least-once, ordered per show by `version`**. Clients ignore deltas with `version ≤ local` and refetch on gaps. A seat marked `H` to other users is shown to the owner as `M` by merging with the owner's hold locally.

## 13. Implementation notes (Phase 2)

What is built and how it differs from the design above:

| Area             | As built                                                                                                                                                                                                                              |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Refresh cookie   | Named `tb_rt`; `HttpOnly; SameSite=Strict; Path=/api/v1/auth`; `Secure` in production                                                                                                                                                 |
| CSRF             | `POST /auth/refresh` and `POST /auth/logout` require `X-Requested-With: theatre-buddy` (403 otherwise)                                                                                                                                |
| Refresh rotation | Every refresh issues a new token. A rotated token presented again within 20 s is treated as a two-tab race and honoured; later reuse revokes the whole session family (`SESSION_REVOKED`)                                             |
| Lockout          | 10 consecutive failed logins lock the account for 15 minutes (`423 ACCOUNT_LOCKED` with `meta.retryAfterSeconds`)                                                                                                                     |
| Rate limits      | Register 5 / 10 min per IP; login 10 / 5 min per IP + email and 30 / 5 min per IP; refresh 60 / 5 min per IP                                                                                                                          |
| Not built yet    | Guest OTP (D3: off in v1), password reset (needs email delivery), booking lookup. Admin _read_ endpoints arrive with the admin UI in Phase 8                                                                                          |
| Discovery        | `GET /venues/{idOrSlug}/shows?date=` added (show times at one theatre, grouped by movie). Theatres and movies are addressable by slug or id. `GET /events` lists "now showing" only: published movies with at least one bookable show |
| Dates            | `date` parameters are calendar days in each theatre's own time zone; without `date`, "today" is computed in the city's (or theatre's) zone                                                                                            |
| Search           | Prefix full-text (`gal` → Galaxy) plus trigram typo matching (`word_similarity ≥ 0.40`); Devanagari and other scripts with combining marks are supported                                                                              |
| Pagination       | Ranked lists use an opaque offset cursor (`limit` ≤ 100, offset ≤ 10,000)                                                                                                                                                             |
| Admin writes     | Return `{ id }`. Creating a show with `prices` sets them in the same transaction; `POST /admin/shows/{id}/open-sales` requires a published movie, a future start and a price for every seat category                                  |

## 14. Implementation notes (Phase 3)

| Endpoint                             | As built                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /admin/halls/{hallId}/layouts` | Body `{ spec }`: a layout spec (sections → rows → seat blocks, aisle width, row pitch, rake, curve radius, elements), not raw coordinates. The server generates seats, validates geometry and computes view metrics; any problem returns `422 LAYOUT_INVALID` with `meta.issues` (`OUT_OF_BOUNDS`, `OVERLAP`, `TOO_CLOSE_TO_SCREEN`, `ABOVE_CEILING`, `UNKNOWN_UNSELLABLE_SEAT`, `UNKNOWN_CATEGORY`, `DUPLICATE_LABEL`, `NO_SELLABLE_SEATS`). Returns `{ id, version, seatCount }` |
| `POST /admin/layouts/{id}/publish`   | Makes the draft the hall's active layout and archives the previous one (still immutable, still readable). Publishing twice → `409 LAYOUT_NOT_EDITABLE`                                                                                                                                                                                                                                                                                                                             |
| `GET /admin/layouts/{id}`            | Draft preview for the theatre's managers                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `GET /layouts/{id}`                  | Published and archived layouts only; `Cache-Control: public, max-age=31536000, immutable`                                                                                                                                                                                                                                                                                                                                                                                          |
| `GET /shows/{id}/seat-map`           | Seats not in the show's inventory (unsellable) are absent; clients treat absent seats as unavailable. Expired holds are reported as `A`                                                                                                                                                                                                                                                                                                                                            |
| `POST /admin/shows/{id}/open-sales`  | Now also requires a published layout (`422 LAYOUT_REQUIRED`); prices are required for the categories the layout actually uses, not every category of the theatre. Freezes `shows.layout_id` and creates the show's `show_seats` in the same transaction                                                                                                                                                                                                                            |
| `GET /shows/{id}`                    | Adds `layoutId`                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |

## 15. Implementation notes (Phase 4)

`POST /shows/{id}/group-recommendations` is public and rate limited (60 per minute per IP). It reads live seat states, counting expired holds as free. It returns `410 SHOW_NOT_ON_SALE` for shows that are visible but no longer selling, and `404` otherwise. `categoryIds` must be UUIDs, and `wheelchairSpaces` cannot exceed `groupSize`. Each recommendation's `total` uses the theatre's currency.

## 16. Implementation notes (Phase 6)

| Endpoint / event                     | As built                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Owners                               | Users only (guest checkout is off, D3). Every hold endpoint requires a signed-in user; another customer's hold is `404`                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `POST /shows/{showId}/holds`         | `Idempotency-Key` required (8–64 chars of `A-Za-z0-9_-:.`; `400 IDEMPOTENCY_KEY_REQUIRED` when missing). Replays return the stored 201 with a fresh `serverTime` and `Idempotent-Replayed: true`. `expectedVersion` is accepted and ignored. Seat ids must be unique UUIDs (`400` otherwise); more than 10 → `422 TOO_MANY_SEATS`. `409 SEAT_UNAVAILABLE` `meta` is `{ unavailableSeatIds, availabilityVersion }`, or `{ unavailableSeatIds: [], contendedSeatIds }` when the seats were locked by another request for over 2 s. TTL: the show's `hold_ttl_seconds`, else the theatre's (default 480) |
| `GET /shows/{showId}/my-hold`        | **New.** `{ hold: Hold \| null }`: the caller's live hold on the show (instead of a `myHold` field on the public, cache-shared seat map). Used to restore a reservation after a reload or on a second device                                                                                                                                                                                                                                                                                                                                                                                          |
| `GET /holds/{holdId}`                | A hold whose time has run out is reported `EXPIRED` even before the sweeper marks it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `PUT /holds/{holdId}/seats`          | As specified; same seat set → no change and no version bump. `409 HOLD_EXPIRED` for ended holds                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `POST /holds/{holdId}/extend`        | Returns the full hold (a superset of `{ expiresAt, extensionsRemaining }`). +2 min once, never past 20 min after creation (`409 EXTENSION_LIMIT`)                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `DELETE /holds/{holdId}`             | `204`, idempotent. A hold in `CHECKOUT` → `409 INVALID_STATE_TRANSITION` (Phase 7 releases it through the booking)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Rate limits                          | Create and replace: 10 per minute per customer (`429 RATE_LIMITED` with `Retry-After`) and 60 per minute per IP                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `GET /admin/reservations/invariants` | **New**, platform admins: `{ ok, violations[] }` from the invariant checker                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Error codes                          | Added: `SEAT_UNAVAILABLE`, `SEATS_NOT_IN_SHOW`, `TOO_MANY_SEATS`, `HOLD_LIMIT_REACHED` (`meta.existingHoldId`), `HOLD_EXPIRED`, `EXTENSION_LIMIT`, `IDEMPOTENCY_KEY_REQUIRED`, `IDEMPOTENCY_IN_PROGRESS`, `IDEMPOTENCY_KEY_REUSED`. `ORPHAN_SEAT_RULE` is not implemented (no theatre enforces it yet)                                                                                                                                                                                                                                                                                                |
| Socket.IO                            | Namespace `/live`, path `/socket.io`; contracts in `packages/contracts/src/realtime.ts`. `show:subscribe` acks `{ ok, currentVersion, resync }` (`resync` is true only when `knownVersion` was sent and differs); unknown shows ack `{ ok: false, error: 'NOT_FOUND' }`. `hold:subscribe { holdId, token? }` checks ownership against the database, using the handshake token or a fresh `token` in the payload; failures ack `UNAUTHENTICATED` or `NOT_FOUND`. `ping` answers with the API server's clock                                                                                            |
| Events                               | `seat:status_changed`, `show:resync_required` (oversized deltas and after the API's `LISTEN` connection reconnects), `hold:expiring` (once per expiry time, 45–60 s before), `hold:expired` (`releasedSeatIds` = the hold's seats; empty when the owner's own new hold closed a lapsed one). `show:status_changed` and `booking:status_changed` are not emitted yet                                                                                                                                                                                                                                   |

## 17. Implementation notes (Phase 7b)

| Endpoint                                   | As built                                                                                                                                                                                                                                                                                                                                                                                        |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Owners                                     | Signed-in users only (D3). Others' bookings, payments and tickets are `404`                                                                                                                                                                                                                                                                                                                     |
| `POST /bookings/quote`                     | `200` quote (§8). A rejected coupon is reported in `coupon` with `reason` (`NOT_FOUND`, `INACTIVE`, `NOT_STARTED`, `EXPIRED`, `WRONG_THEATRE`, `WRONG_MOVIE`, `MIN_ORDER_NOT_MET`, `USAGE_LIMIT_REACHED`), never as an error. A hold already in checkout → `409 INVALID_STATE_TRANSITION` with `meta.bookingId`                                                                                 |
| `POST /bookings`                           | `Idempotency-Key` required; replays return the stored `201` with `Idempotent-Replayed: true`. `422 COUPON_INVALID` (`meta.reason`, `meta.quote`) is checked before `409 PRICE_CHANGED` (`meta.quote`). A zero-total booking is returned already `CONFIRMED` (no payment step). `contact` is optional; the account email is used otherwise. `GUEST_NOT_VERIFIED` is not used (no guest checkout) |
| `GET /bookings/{id}`                       | Adds `createdAt`, `coupon`, and `cancellation { allowed, blockedReason, deadline, refund }`. Staff with `VENUE_MANAGER` or `BOX_OFFICE` at the theatre (and platform admins) can read it too                                                                                                                                                                                                    |
| `GET /me/bookings`                         | **New.** Booking history, newest first: `?limit=1..50` (default 20) and an opaque `cursor` → `{ items, nextCursor }`                                                                                                                                                                                                                                                                            |
| `POST /bookings/{id}/cancel`               | `Idempotency-Key` required. `200 { status: CANCELLED, refund: null }` for unpaid bookings; `202 { status: REFUND_PENDING, refund }` for paid ones; `409 CANCELLATION_WINDOW_CLOSED` from 2 hours before the show (`meta.deadline`); `409 INVALID_STATE_TRANSITION` otherwise                                                                                                                    |
| `POST /bookings/{id}/payments`             | `Idempotency-Key` required; a retry with the same key returns the same provider payment. The hold already moved to `CHECKOUT` at `POST /bookings`, not here (§9 "side effect" is done by checkout). `409 HOLD_EXPIRED` once the payment deadline has passed; `409 INVALID_STATE_TRANSITION` for a booking that is not `PENDING_PAYMENT`, costs nothing, or has a payment PROCESSING/SUCCEEDED   |
| `GET …/payments/latest`                    | `PaymentStatusResponse`; `404` before the first attempt                                                                                                                                                                                                                                                                                                                                         |
| `POST …/payments/confirm-return`           | Asks the provider (`getPayment`) and records the answer like a webhook; returns the same shape as `latest`                                                                                                                                                                                                                                                                                      |
| `POST /payments/webhooks/{provider}`       | `{provider}` is the configured provider in lower case (`fake`, `stripe`); others `404`. Body must be `application/json` (signature over the raw bytes). `200 { received: true, duplicate }`                                                                                                                                                                                                     |
| `POST /payments/fake/{paymentId}/complete` | **New, development only** (`PAYMENT_PROVIDER=FAKE`, never in production): `{ outcome: SUCCEED \| DECLINE }` for the owner's attempt; the FAKE provider then sends its signed webhook                                                                                                                                                                                                            |
| `GET /bookings/{id}/tickets`               | Owner only. `qr` is the signed token; `qrSvgUrl` the image URL                                                                                                                                                                                                                                                                                                                                  |
| `GET /tickets/{id}/qr.svg`                 | Owner only (`Authorization` header, so the web app fetches it rather than using a bare `<img src>`); `Cache-Control: private, no-store`                                                                                                                                                                                                                                                         |
| `GET /bookings/{id}/tickets.pdf`           | **Not built** (optional in Phase 7b); the confirmation email carries the QR codes as images                                                                                                                                                                                                                                                                                                     |
| `POST /tickets/verify`                     | `STAFF` with `SCANNER`, `BOX_OFFICE` or `VENUE_MANAGER` at the show's theatre, or `PLATFORM_ADMIN`; others `403`. Always `200` with `result`; `firstScannedAt` for `ALREADY_USED`                                                                                                                                                                                                               |
| Rate limits                                | Per IP: quote 60/min, checkout 30/min, payments 30/min, cancel 20/min, confirm-return 60/min, webhooks 600/min, ticket verify 600/min                                                                                                                                                                                                                                                           |
| WebSocket                                  | `booking:status_changed` is still not emitted: the outbox carries `booking.*` events, and the web app polls `payments/latest` on the pending screen                                                                                                                                                                                                                                             |
