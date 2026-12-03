# 11 — Design System

The redesign brief, flow and ownership are in [docs/13](13-redesign.md). This document is the reference for the tokens and components in `apps/web/src/design-system`.

## 1. Concept: "a bright lobby around a black auditorium"

The page is a quiet, warm bone lobby with ink type and one signal orange for actions. The **stage** (seat map, 3D view, ticket stub) is a black box set into the page, the way a dark auditorium sits inside a bright lobby. Boldness is spent on the stage; everything else stays disciplined: 1 px borders instead of shadows, small radii, no gradients except the stage's screen glow, sentence case, no all-caps or eyebrow labels.

Structure and flow follow the familiar Indian booking-site pattern (top bar with search and city, banner, poster rows, show times by cinema, seat layout, summary). We copy structure only, never another site's name, logo, colours, icons, illustrations or copy.

## 2. Colour tokens (`theme.css`)

| Token                                   | Hex                         | Use                                                                        |
| --------------------------------------- | --------------------------- | -------------------------------------------------------------------------- |
| `canvas`                                | #EEEDE8                     | Page background (warm bone)                                                |
| `paper`                                 | #FAF9F6                     | Cards, sheets, inputs                                                      |
| `sunk`                                  | #E4E2DB                     | Hover, pressed, quiet fills, skeletons                                     |
| `line`                                  | #CFCCC2                     | Borders, dividers, unselected chip outlines                                |
| `ink`                                   | #0D0D0D                     | Text, the top bar, primary outlines, selected chips                        |
| `ink-soft`                              | #222220                     | Raised surfaces on ink (top-bar hover, dividers)                           |
| `ink-muted`                             | #484640                     | Secondary text, placeholders                                               |
| `ink-faint`                             | #8A877D                     | Disabled graphics only (3.1:1, never text)                                 |
| `signal`                                | #FF4F1F                     | Primary actions. **Ink text on signal**, never white; never text on bone   |
| `signal-deep`                           | #D93D12                     | Pressed primary (momentary)                                                |
| `signal-text`                           | #B8330C                     | The rare signal-coloured text or link on bone                              |
| `marquee`                               | #F4C21B                     | "Filling fast" and highlights, never text                                  |
| `stage` / `stage-raised` / `stage-line` | #0D0D0D / #1A1A18 / #3A3935 | The black stage box                                                        |
| `bone` / `bone-muted`                   | #EEEDE8 / #A9A69C           | Text on ink and on the stage                                               |
| `success` / `success-bright`            | #1F7A4A / #3CCF7F           | Available show times, confirmations (on bone) / available seats (on stage) |
| `danger`                                | #C42B14                     | Errors, destructive actions                                                |
| `velvet` / `lagoon`                     | #E0607E / #4FC1B6           | Premium / recliner seat graphics on the stage                              |

Checked pairs (WCAG 2.2): ink on canvas 16.6:1; ink-muted on canvas 8.0:1 (9.0:1 on paper); ink on signal 5.9:1; signal-text on canvas 5.1:1 (5.7:1 on paper); bone on ink 16.6:1; bone-muted on ink 8.0:1; danger on paper 5.4:1; success on canvas 4.5:1. Signal as text on bone is 2.8:1 and is never used. Ink on `signal-deep` is only 4.3:1, so the primary button's hover is an ink inset ring and `signal-deep` is only the momentary pressed state.

The old names (`house-*`, `projector*`, `aisle*`) are temporary aliases onto the light theme; code that is touched moves to the names above.

## 3. Typography

| Role                                    | Face                                    | Notes                                                                      |
| --------------------------------------- | --------------------------------------- | -------------------------------------------------------------------------- |
| Headlines, film titles (`font-display`) | Archivo Variable, condensed (72 %), 800 | Never below 25 px                                                          |
| Wordmark only (`font-wordmark`)         | Archivo Variable, expanded (125 %), 900 | "Theatre Buddy"; tagline "Find your seat. Feel your view. Enjoy the show." |
| Body and UI                             | Hanken Grotesk Variable                 | `line-height: 1.55`                                                        |
| Ticket data only (`font-mono`)          | JetBrains Mono Variable                 | Seat numbers, show times and prices on tickets, booking references         |

All self-hosted (OFL). Scale 1.25 on 16 px: 12 · 14 · 16 · 20 · 25 · 31 · 39 · 49 · 61. Numbers that change use `tabular`.

## 4. Shape, focus, motion

- Radii `sm` 4, `md` 8, `lg` 12, `sheet` 16 (top corners of bottom sheets). Borders, not shadows (the one exception is a floating popover).
- **Focus:** one 2 px ring, 2 px offset, colour `var(--focus-ring)`: ink on the page. Dark surfaces add `focus-on-dark` (bone ring); paper panels inside them add `focus-on-light`. The stage box should carry `focus-on-dark`.
- **Touch targets:** interactive controls are at least 44 px on phones (`Button` md, `Chip`, `IconButton`, top-bar controls).
- **Motion:** hover 120 ms colour only; sheets 220 ms `--ease-panel`; the banner rotates every 7 s and never with reduced motion. `prefers-reduced-motion` turns all transitions off globally.

## 5. Components

| Component                     | API                                                                                                                                                                                                                                                                                                                             |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Button`, `ButtonLink`        | `variant`: `primary` (signal, ink text), `secondary` (ink outline on paper), `quiet` (= `ghost`), `danger`, `stage` (bone outline on the stage). `size`: `sm` 36 px (dense desktop only), `md` 44 px, `lg` 48 px. `buttonClasses(variant, extra, size)` for other elements                                                      |
| `IconButton`                  | Round 44 px; `label` (required accessible name), `tone`: `paper`, `ink` (top bar), `stage`                                                                                                                                                                                                                                      |
| `Icon`                        | Our own 24 px line icons: search, chevrons, menu, close, pause, play, pin, user, ticket, arrow. Hidden from assistive tech unless given `label`                                                                                                                                                                                 |
| `Chip`                        | Toggle pill for filters: `selected` (sets `aria-pressed`). Off: `line` outline on paper; on: ink fill, bone text. `chipClasses(selected)` for custom elements                                                                                                                                                                   |
| `ChipLink`                    | A chip that navigates (e.g. an experience filter)                                                                                                                                                                                                                                                                               |
| `Tag`                         | Static pill for formats, languages, certificates; `tone="stage"` on the stage                                                                                                                                                                                                                                                   |
| `TextField`                   | Labelled input with hint and error wired to `aria-describedby` / `aria-invalid`                                                                                                                                                                                                                                                 |
| `InlineAlert`                 | `tone` success / danger / neutral; danger uses `role="alert"`                                                                                                                                                                                                                                                                   |
| `EmptyState`, `QueryError`    | `QueryError` offers "Try again", except for 403, where it says "You don't have access to this" and offers no retry                                                                                                                                                                                                              |
| `Skeleton`                    | Pulse placeholder; `tone="stage"` on the stage                                                                                                                                                                                                                                                                                  |
| `Sheet`                       | Modal: bottom sheet on phones, centred dialog from 640 px. `open`, `onClose`, `title` (accessible name), `description?`, `footer?`, `size` sm/md/lg, `initialFocus?`. Focus moves to the first control in the content, Tab is trapped, Escape and the backdrop close it, the app behind is `inert`, focus returns to the opener |
| `Rail`                        | Horizontal scroller list (`label`, `<li>` children with fixed widths, `arrowTop`). Swipe with snap points on phones, previous / next buttons from 768 px                                                                                                                                                                        |
| `Wordmark`                    | `size` sm / md; inherits colour                                                                                                                                                                                                                                                                                                 |
| `SeatGlyph`, `WheelchairMark` | Seat and access symbols for the seat map (stage graphics)                                                                                                                                                                                                                                                                       |

Every data-driven section ships loading (skeleton), empty and error states.

## 6. App shell

- **Top bar** (ink, sticky): wordmark, search ("Search for movies and cinemas"), city picker, Sign in (primary) or the account menu (My bookings, Your account, Admin for staff, Sign out). A slim second row: Movies, Cinemas, and on the right My bookings and Admin. Under 768 px: menu button (sections and city), search icon opening a full-width field, account.
- **Footer** (bone, quiet): wordmark, tagline, links, OpenStreetMap and TMDB attributions, service status.
- **Home:** banner carousel of films now showing (blurred poster backdrop under a flat ink veil, poster, facts, our own one-line pitch, Book tickets); "Now showing in {city}" poster rail with language chips; "Cinemas in {city}" with experience chips (IMAX, Dolby Atmos, recliners, wheelchair access) and a cinema rail; a stage panel explaining seat preview.

## 7. Voice

Name things as people see them ("Cinema", "Show time", "Book tickets"). One action keeps one name through the flow. Errors say what happened and what to do. Empty states invite an action. Sentence case, plain verbs, no arrows appended to buttons.
