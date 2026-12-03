# 13. Redesign: "a bright lobby around a black auditorium"

Owner request (2026-12-04): use the **UX structure of BookMyShow** (how people find a film, a show and seats) with the **colour theme of tovmach.com**, keep and refine our 3D view, and make the UI much cleaner.

We copy _structure and flow_, never branding: no BookMyShow name, logo, red, icons, illustrations or copy; no tovmach logo, artwork or text. Theatre Buddy keeps its own name and voice.

## 1. Tokens (apps/web/src/design-system/theme.css)

| Token                                   | Hex                         | Use                                                                                   |
| --------------------------------------- | --------------------------- | ------------------------------------------------------------------------------------- |
| `canvas`                                | #EEEDE8                     | page background (warm bone)                                                           |
| `paper`                                 | #FAF9F6                     | cards, sheets, inputs                                                                 |
| `sunk`                                  | #E4E2DB                     | hover, pressed, quiet fills                                                           |
| `line`                                  | #CFCCC2                     | borders, dividers                                                                     |
| `ink`                                   | #0D0D0D                     | text, the top bar, primary outlines                                                   |
| `ink-soft`                              | #222220                     | raised dark surfaces                                                                  |
| `ink-muted`                             | #484640                     | secondary text                                                                        |
| `ink-faint`                             | #8A877D                     | disabled, placeholders (graphics only)                                                |
| `signal`                                | #FF4F1F                     | primary actions: **ink text on signal**, never white; never small signal text on bone |
| `signal-deep`                           | #D93D12                     | pressed primary                                                                       |
| `signal-text`                           | #B8330C                     | the rare case of signal-coloured text on bone                                         |
| `marquee`                               | #F4C21B                     | "filling fast" and highlights, never text                                             |
| `stage` / `stage-raised` / `stage-line` | #0D0D0D / #1A1A18 / #3A3935 | the black auditorium box: seat map, 3D view, the ticket stub                          |
| `bone` / `bone-muted`                   | #EEEDE8 / #A9A69C           | text on the stage                                                                     |
| `success` / `success-bright`            | #1F7A4A / #3CCF7F           | available show times (on bone) / available seats (on stage)                           |
| `danger`                                | #C42B14                     | errors                                                                                |
| `velvet` / `lagoon`                     | #E0607E / #4FC1B6           | premium / recliner seat graphics on the stage                                         |

The old names (`house-*`, `projector*`, `aisle*`) are temporary aliases mapped to the light theme. Code you touch moves to the new names; the aliases are removed once nothing uses them.

**Type:** Archivo Variable (width axis) for display: condensed (≈72 %) and heavy for headlines and film titles, expanded (≈125 %) only for the wordmark. Hanken Grotesk for body and UI. JetBrains Mono **only for ticket data**: seat numbers, show times, prices on tickets, booking references. Sentence case; no all-caps labels, no eyebrow labels.

**Shape:** small radii (4/8/12 px), 1 px `line` borders instead of shadows, no gradients except the stage's screen glow.

## 2. The one bold idea

The page is light and quiet. The **stage** (seat map + 3D view + ticket stub) is a black box set into the bone page, as tovmach sets a black 3D room inside a light page. Spend boldness there; keep everything else disciplined.

## 3. Flow (BookMyShow structure)

1. **Top bar** (ink): wordmark, search ("Search for movies, cinemas"), city picker, sign in / account. A thin secondary row: Movies, Cinemas (and Admin for staff).
2. **Home:** a wide banner carousel of films now showing (poster art from TMDB, our own copy), a "Now showing in Bengaluru" poster row with language chips, a "Cinemas near you" row, then other rows as data allows.
3. **Film page:** a wide hero (blurred backdrop from the poster, poster, title, formats as chips such as 2D, IMAX, 4DX, languages, runtime, genres, certificate, release date) with a prominent **Book tickets**; about, cast.
4. **Book tickets:** if the film has several languages or formats, a small chooser sheet first. Then the **show times page**: film title bar, a horizontal date strip, filters (format, price range, show time of day), and one row per cinema with its time chips. Chip outline colour: available `success`, filling fast `marquee`, nearly sold out `signal`; unavailable chips are disabled. Legend at the bottom.
5. **How many seats?** a sheet with 1–10, then the **seat layout**: title bar with film, cinema, date and a time-chip strip to switch shows; the stage box with seats grouped under price-class headings (for example "₹350 Prime"), "All eyes this way" screen marker at the bottom of the stage (screen nearest the bottom edge, as booking sites draw it); the selected seat opens our **3D view from that seat** inside the stage; a fixed bottom bar "Pay ₹…" once seats are chosen.
6. **Summary** (order summary, booking fee, total, coupon), payment, **confirmation as a ticket stub** (stage black, mono details, QR), My bookings.

Live updates, reservations, group finder, hold countdown and every existing behaviour stay; only presentation and flow change. Existing tests may change only where the visible text or structure intentionally changed, and each such change is listed in the report.

## 4. Ownership during the redesign

| Part          | Owns                                                                                                                                     |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| R1 foundation | `design-system/*`, `app/*` (top bar, footer, layout), `features/home/*`, admin readability pass on the new theme                         |
| R2 discovery  | `features/discovery/*` (film page, show times page, cinemas, search)                                                                     |
| R3 booking    | `features/seat-map/*` (presentation), `features/group-seating/*`, `features/reservation/*`, `features/checkout/*`, `features/bookings/*` |
| R4 3D         | `features/seat-view-3d/*`                                                                                                                |

Shared rules: do not edit another part's folders; if you need a new shared component, build it inside your folder and say so in your report; R1 may promote it later.
