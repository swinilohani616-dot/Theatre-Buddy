# 11 — Design System

## 1. Design concept: "the house lights are down"

Theatre Buddy should feel like sitting in an auditorium a minute before the film starts. The room is dark, the screen is the only real light, the seats are velvet, and small amber step lights show you the way. Every visual choice comes from that room:

| Room element                                                        | Becomes                                                             |
| ------------------------------------------------------------------- | ------------------------------------------------------------------- |
| The dark house (a deep, slightly purple darkness, never flat black) | Background surfaces                                                 |
| Projector light on the screen (warm white)                          | Primary text, and the glow at the top of the seat map               |
| Velvet seats                                                        | Premium category colour and surface warmth                          |
| Amber aisle step lights                                             | The single action colour: buttons, focus rings, your selected seats |
| The marquee and title card                                          | Display typography for movie titles                                 |

**Where we spend boldness:** in one place only, the seat map. Its screen glows and casts light down over the rows. When you open the 3D view, the interface "dims the house lights" (chrome fades to near-dark) while the camera moves to your seat. That is the single orchestrated moment of motion. Everything else stays quiet, legible and disciplined.

**Defaults we deliberately avoided:** flat near-black with one neon accent; a uniform card kit with identical shadows; ALL-CAPS eyebrow labels; gradient washes as decoration; stats-style hero. The hero is instead the product's signature: a real view from a seat.

## 2. Colour tokens

### Base palette

| Token             | Hex       | Use                                                                                                       |
| ----------------- | --------- | --------------------------------------------------------------------------------------------------------- |
| `house-950`       | `#120F1A` | App background (the dark house)                                                                           |
| `house-900`       | `#1A1624` | Raised surfaces: panels, sheets                                                                           |
| `house-800`       | `#252033` | Inputs, hover surfaces, dividers on dark                                                                  |
| `house-600`       | `#4A4360` | Decorative borders and dividers only (2.0:1, not for meaningful graphics)                                 |
| `house-500`       | `#7A7294` | Hatching for seats held by others, inactive icons (4.2:1)                                                 |
| `projector`       | `#F3ECDF` | Primary text, screen glow                                                                                 |
| `projector-muted` | `#B9B0C4` | Secondary text                                                                                            |
| `aisle`           | `#E9A23B` | Primary action, focus ring, **your** selected seats                                                       |
| `aisle-deep`      | `#B87A1E` | Pressed state of primary actions                                                                          |
| `velvet`          | `#B4485F` | Premium category (seat strokes and fills, 3.6:1; use `velvet-text` `#D9728A`, 6.1:1, when it labels text) |
| `lagoon`          | `#4FA8A0` | Recliner category                                                                                         |
| `success`         | `#5DBB7E` | Confirmed booking, ticket valid                                                                           |
| `danger`          | `#E25C4B` | Errors, destructive actions                                                                               |

Contrast, computed with the WCAG 2.2 formula: `projector` on `house-950` 16.1:1; `projector-muted` on `house-950` 9.1:1; `house-950` text on `aisle` buttons 8.7:1; `lagoon` 6.7:1; `velvet` 3.6:1; `house-500` 4.2:1. All text pairs meet AA (body text AAA). All meaningful seat graphics meet the 3:1 non-text minimum.

Categories are venue-configurable (`seat_categories.color_hex`). The defaults above were chosen to stay distinct from `aisle` (selected) and from each other under the common colour-vision deficiencies. **Colour is never the only signal** (§4).

### Light usage

A subtle radial "screen glow" (`projector` at 6–10% opacity) appears only at the top of the seat map and behind the hero seat view. No other gradients.

## 3. Typography

| Role                                              | Typeface                            | Why                                                                                                                         |
| ------------------------------------------------- | ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Display: movie titles, hero headline, page titles | **Big Shoulders Display** (600–800) | Tall, condensed letterforms descended from marquee and signage lettering: cinematic without imitating any studio's branding |
| Text and UI                                       | **Hanken Grotesk** (400, 500, 600)  | Calm, legible at small sizes on dark backgrounds; has tabular figures for prices, times and countdowns                      |

Both are open-source (SIL OFL) and self-hosted via `@fontsource` packages, so there are no third-party font requests.

**Type scale** (1.25 ratio, 16 px base): 12 · 14 · 16 · 20 · 25 · 31 · 39 · 49 · 61 px. Display sizes use the display face with `letter-spacing: 0.01em`; text uses `line-height: 1.55` for body and 1.2 for headings. Line length ≤ 72 characters.

**Rules:** sentence case everywhere (no all-caps labels); prices, times, seat counts and countdowns use `font-variant-numeric: tabular-nums` so they do not jitter; the display face never goes below 25 px.

## 4. Seat visual language (the most important component)

Each seat state has its own **shape treatment** as well as its own colour, so the map works in greyscale and for colour-blind users.

| State                        | Treatment                                                        | Meaning for the user               |
| ---------------------------- | ---------------------------------------------------------------- | ---------------------------------- |
| Available                    | Outlined seat glyph, stroke in category colour, transparent fill | You can pick this                  |
| Selected (by me)             | Solid `aisle` fill, dark check mark                              | In your selection                  |
| Held by me (after reserving) | Solid `aisle` fill with a small clock badge                      | Reserved for you, timer running    |
| Held by someone else         | Diagonal hatching in `house-500`                                 | Someone is booking it, may free up |
| Booked                       | Solid `house-800` fill, no outline                               | Taken                              |
| Blocked                      | `house-800` fill with a small ×                                  | Not for sale                       |
| Wheelchair space / companion | Accessibility symbol inside the glyph                            | Accessible seating                 |
| Group suggestion             | Soft `aisle` halo around the suggested seats                     | Recommended for your group         |

The seat glyph is a rounded rectangle with a slightly raised back edge, so seats read as seats and their facing direction is visible on curved rows. The legend is always visible on desktop and one tap away on mobile.

**Screen reader label:** "Row B, seat 7, Premium, ₹350, available". Arrow keys move between seats, Enter selects. Focus uses a 2 px `aisle` ring with a 2 px offset.

## 5. Shape, spacing and elevation

| Token          | Value                                                                           | Use                                           |
| -------------- | ------------------------------------------------------------------------------- | --------------------------------------------- |
| Spacing scale  | 4 · 8 · 12 · 16 · 24 · 32 · 48 · 64 · 96 px                                     |                                               |
| Radius `sm`    | 6 px                                                                            | Inputs, chips, seat glyphs                    |
| Radius `md`    | 10 px                                                                           | Buttons, list rows                            |
| Radius `lg`    | 16 px                                                                           | Panels, dialogs                               |
| Radius `sheet` | 20 px (top corners)                                                             | Mobile bottom sheets                          |
| Elevation      | Surfaces step up in lightness (`house-950 → 900 → 800`) instead of drop shadows | Dark UIs show depth through light, not shadow |

Content is **left-aligned**. Centred text is reserved for the hero headline and empty states.

## 6. Layout

Breakpoints: `sm` 640 · `md` 768 · `lg` 1024 · `xl` 1280 · `2xl` 1536. Max content width 1280 px.

### Show page (seat selection), desktop ≥ 1024 px

```
┌──────────────────────────────────────────────────────────────────────┐
│ Header: logo · city · search · account                               │
├──────────────────────────────────────────────┬───────────────────────┤
│              ╭──── screen glow ────╮         │ Movie title (display) │
│                                              │ Galaxy Central, Audi 3│
│   A  ○ ○ ○ ○   ○ ○ ○ ○ ○ ○ ○ ○   ○ ○ ○ ○     │ Sat 20 Dec, 8:00 pm   │
│   B  ○ ○ ○ ○   ○ ○ ● ● ○ ○ ○ ○   ○ ○ ○ ○     │───────────────────────│
│   C  ○ ○ ▨ ▨   ○ ○ ○ ○ ○ ○ ○ ○   ○ ○ ○ ○     │ Group finder          │
│   …  (drawn to scale from coordinates)       │ [ 4 people ] [Find]   │
│                                              │───────────────────────│
│   Legend · zoom controls                     │ B7, B8 · Premium      │
│                                              │ ₹700        [Reserve] │
│                                              │ View from B7 (3D)     │
└──────────────────────────────────────────────┴───────────────────────┘
```

### Show page, mobile < 768 px

```
┌──────────────────────────┐
│ ← Title, time            │
│   ╭─ screen glow ─╮      │
│  pinch-zoom seat map     │
│  (fills the viewport)    │
│                          │
├──────────────────────────┤  ← bottom sheet, drag up for
│ B7, B8   ₹700  [Reserve] │     group finder, legend, 3D view
└──────────────────────────┘
```

### Home

The hero is a rendered view from a good seat in one of our own procedurally generated auditoriums, with the headline "See the screen from your seat before you book." and the search field (city, movie or theatre) directly beneath. Below: now showing (poster rail), theatres near you, and a short three-step explanation of group seating and 3D view. The three steps are a real sequence, so numbering them is appropriate.

## 7. Motion

| Motion                                   | Duration / easing                                              | Notes                                            |
| ---------------------------------------- | -------------------------------------------------------------- | ------------------------------------------------ |
| Hover, press                             | 120 ms ease-out                                                | Colour and lightness only, no movement           |
| Panels, sheets, dialogs opening          | 220 ms `cubic-bezier(0.2, 0.8, 0.2, 1)`                        | Responds to a user action                        |
| Seat selected                            | 160 ms fill transition                                         | No bounce                                        |
| Seat taken by someone else (live update) | Single 600 ms pulse, then hatched                              | Draws attention to a change the user didn't make |
| **House lights down** (2D → 3D)          | 900 ms; chrome fades to 15% while the camera flies to the seat | The one orchestrated moment                      |

No scroll-triggered entrance animations. `prefers-reduced-motion`: all transitions become instant cross-fades, and the camera cuts directly to the seat.

## 8. Imagery

- **Our own renders first:** hero and theatre-card imagery are rendered from the procedural 3D auditoriums. They are original, always match the real layouts, and need no licensing.
- **Theatre photography:** openly licensed only (e.g. Unsplash licence), recorded with source and author in `apps/web/public/images/CREDITS.md`.
- **Movie artwork:** seed movies are fictional, with original artwork (no copyrighted posters). Images use explicit `width`/`height` and AVIF/WebP with lazy loading below the fold.

## 9. Voice and copy

- Name things as users see them: "Theatre", "Show time", "Reserve seats", not "venue" or "hold".
- One action keeps one name through the flow: **Reserve seats** → "Seats reserved for 8:00" → **Pay ₹1,908** → "Booked".
- Errors say what happened and what to do: "B7 was just taken. We've picked the closest seats that are still free." No apologies, no vague "Something went wrong" without a next step.
- Empty states invite an action: "No shows on this date. Try tomorrow or another theatre."
- Sentence case, plain verbs, no filler, no arrows appended to buttons.

## 10. Components (in `apps/web/src/design-system`)

| Group      | Components                                                                                                                           |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Primitives | Button (primary, secondary, ghost, danger), IconButton, Input, Select, Stepper (group size), Chip, Badge, Tooltip, Skeleton, Spinner |
| Containers | Panel, Dialog, BottomSheet, Drawer (admin), Tabs                                                                                     |
| Feedback   | Toast, InlineAlert, EmptyState, ErrorState, Countdown                                                                                |
| Domain     | SeatGlyph, SeatLegend, PriceTag, ShowTimeChip, PosterCard, TheatreRow, TicketCard (with QR), BookingSummary                          |
| Admin      | DataTable (sorting, cursor pagination), FilterBar, FormSection, StatTile (used only where a number is the point)                     |

Every data-driven component ships with loading (skeleton), empty and error states as part of its API, not as an afterthought.

## 11. Page inventory

| Area     | Pages                                                                                                                                   |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Public   | Home, Theatres (search + filters), Theatre detail, Movies, Movie detail with show times, Show (seat selection + group finder + 3D view) |
| Account  | Sign in, Create account, Profile, My bookings, Booking detail with tickets                                                              |
| Checkout | Summary, Payment, Payment pending, Booked (confirmation with QR)                                                                        |
| Admin    | Overview, Theatres, Halls, Layout editor, Shows and pricing, Bookings, Live seat monitor, Users, Audit log                              |
