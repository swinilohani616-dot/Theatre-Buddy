# 12 Catalog data: sources, licences, and what is real

The local catalog is **real Bengaluru data** (as of 4 Dec 2026): ten real cinemas and the thirteen films confirmed showing there. **Show times, seat maps and exact prices are generated or assumed**, because no public API offers them.

## Pipeline

```
bengaluru-research.json ──┐
OSM Overpass API ─────────┼─► pnpm catalog:import ─► seeds/bengaluru-catalog.json ─► pnpm db:seed
TMDB API (optional) ──────┘        (network)          (committed snapshot)          (offline, deterministic)
```

- `apps/api/database/catalog/`: the API clients (`overpass-client.ts`, `tmdb-client.ts`), the pure matching and assembly logic (`build-snapshot.ts`) and the importer CLI (`import-catalog.ts`). The clients are small and typed. They validate every response with Zod, use a 20–90 s timeout and send a generic User-Agent (`theatre-buddy-catalog-importer/1.0`).
- `apps/api/database/seeds/bengaluru-catalog.json`: the snapshot. It holds the cinemas, the films, a `sources` block (API, endpoint, OSM timestamp, licences, matched and unmatched items, fetch errors) and `importedAt`. The seed reads **only** this file, so seeding and tests never touch the network.
- `apps/api/database/seeds/bengaluru-{venues,layouts,pricing,schedule}.ts`: the hand-built parts: which screens are sold, the seat layouts, the price rules and the schedule generator.

## Sources and licences

| Data                                                                  | Source                                                                                                                                                                                                                | Licence / terms                                                                                                                                                                                                                                                      |
| --------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cinema positions, OSM ids, screen counts                              | **OpenStreetMap Overpass API** (`amenity=cinema` in the Bengaluru bounding box)                                                                                                                                       | ODbL 1.0. Attribution "© OpenStreetMap contributors" is shown in the web footer.                                                                                                                                                                                     |
| Film metadata and posters                                             | **TMDB API v3**: `movie/now_playing?region=IN`, `search/movie` and `movie/{id}?append_to_response=release_dates,credits,alternative_titles`. Needs `TMDB_API_READ_TOKEN`.                                             | Free for non-commercial use with the notice "This product uses the TMDB API but is not endorsed or certified by TMDB." The footer shows it while TMDB posters are on screen. Posters are hotlinked from `image.tmdb.org/t/p/w500` and never downloaded or committed. |
| Which cinemas, screens and films; addresses; class names; price bands | Desk research of 4 Dec 2026: District cinema and movie pages, trade press, the IMAX site. See `apps/api/database/catalog/bengaluru-research.json`; every field there is marked `sourced` (with its URL) or `assumed`. | Facts only. Synopses come from TMDB's overview when it has one, otherwise they are written in our own words.                                                                                                                                                         |
| Show times                                                            | **Generated** (`bengaluru-schedule.ts`)                                                                                                                                                                               | BookMyShow and District offer partner-only APIs. They are **not scraped**.                                                                                                                                                                                           |
| Seat layouts                                                          | **Built** from researched facts (`bengaluru-layouts.ts`)                                                                                                                                                              | No seat maps were read.                                                                                                                                                                                                                                              |

## Sourced vs assumed

**Sourced:**

- Cinema names, operators, addresses and postcodes (District).
- Cinema positions (OSM; all ten matched, 40–915 m from the researched estimates).
- Amenities.
- Premium formats per cinema: IMAX at Nexus and Mantri Square; 4DX at Nexus and the Superplex; ICE, P[XL] and LUXE at the Superplex; INSIGNIA at Mall of Asia; GOLD at Nexus.
- Two per-screen seat counts: Nexus Audi 1 = 347 and Superplex ICE = 237.
- Director's Cut: 243 seats over 5 audis, with 750 mm recliners and 1.2 m legroom.
- Premium-format price range ₹600–1,000 and Director's Cut ~₹900.
- Each film's title, languages, runtime, certificate, cast, release date and formats.
- Which films each cinema listed for 4–6 Dec.
- First and last show times and shows per day, from District listings.

**Assumed:**

- All other seat counts, row letters, blocks, aisles, wheelchair spaces and hall dimensions. These follow the typical PVR INOX pattern (Classic front, Prime middle, recliners at the back, three blocks) and the platform's conventions (0.55 m seats, 1.0 m pitch, recliners 0.9 × 1.75 m).
- Per-class prices within the researched bands.
- Weekend from Friday 17:00, a weekday evening uplift of +10 % from 18:00 and a morning discount of −10 % before 12:00.
- Single-screen seat counts and balconies (Santosh 1,000; Kamakhya 800).
- Film programmes where a cinema's listing showed no films.
- A ₹30 + 18 % GST booking fee. Ticket prices are shown GST-inclusive, as Indian booking sites do, so the venues' tax rate is 0.

**Karnataka ₹200 price cap:** notified on 12 Sep 2025 and **stayed** by the Karnataka High Court on 23 Sep 2025. A division bench refused to lift the stay but ordered a refund mechanism, and the latest report found (8 Jul 2026) shows the case still being heard. The cap is therefore **not applied**. If a final ruling restores it, standard-audi prices would be capped at ₹200 plus GST, except premium audis of 75 seats or fewer.

## Screens in the catalog (at most four per cinema)

| Cinema (OSM screens)                           | Screens sold here (seats)                          |
| ---------------------------------------------- | -------------------------------------------------- |
| PVR Nexus (Formerly Forum), Koramangala (12)   | IMAX (324), Audi 1 (347), 4DX (128), GOLD (40)     |
| PVR Superplex Forum Mall, Kanakapura Road (12) | ICE (237), 4DX (128), P[XL] (316), LUXE 1 (60)     |
| INOX Mantri Square, Malleshwaram               | IMAX (324), LASER Audi (172)                       |
| PVR Orion Mall, Dr Rajkumar Road (8)           | Audi 1 (276), Audi 2 (136)                         |
| INOX Megaplex Mall of Asia (14)                | INSIGNIA 1 (50), Audi 1 (172)                      |
| PVR Directors Cut, Forum Rex Walk (5)          | Audi 1 (51), Audi 2 (48)                           |
| Cinepolis VIP Lulu Global Mall (11)            | VIP 1 (40)                                         |
| PVR VR, Whitefield Road                        | Audi 1 (172)                                       |
| Santosh Theatre, Gandhinagar (1)               | Screen 1 (1,000: front stall, rear stall, balcony) |
| Kamakhya 4K Dolby Atmos 3D, Banashankari (1)   | Screen 1 (800: Gold stalls, balcony)               |

That makes 20 screens and 4,821 seats. Rows are lettered from the screen (A = front), skipping I and O; balcony rows are AA, BB and so on. ScreenX and MX4D at Mall of Asia are not modelled: the platform's show formats are 2D, 3D, IMAX and 4DX, and no confirmed film was listed in ScreenX. ICE, P[XL], LUXE, INSIGNIA, GOLD and VIP shows are 2D or 3D shows in that named hall.

## Schedules

For each screen and day, 7 days ahead:

- The first show is between 08:10 and 10:30 (single screens: 10:30).
- Shows run back to back: each film's runtime plus at least 20 minutes of turnaround. Indian runtimes already include the interval.
- Spare evening time is spread between shows. The last show starts no later than 22:30.
- Each screen gets 4–5 shows a day (single screens: 4).
- Films rotate through the screen's programme, so languages mix: Hindi, Kannada, Tamil, Telugu, Malayalam and English.
- A film only plays where the hall supports one of its formats; IMAX and 4DX halls show only IMAX or 4DX releases.
- The database's hall-overlap exclusion constraint is always respected.

## Known gaps

- An event has a single language, so Ramayana is stored once (Hindi, its original language). Its Kannada and other dubbed versions are not separate shows.
- OSM and the research disagree in places, and the snapshot records both:
  - OSM tags Orion with 8 screens and postcode 560025; District says 560055.
  - OSM tags Nexus with 12 screens; an ad listing says 11.
- TMDB enriches 12 of the 13 films. "Mayan: Beyond the Shadows" was not found and keeps its researched data, with no poster.
- TMDB runtimes are used where present. Some differ from District's listing; for example, Eetha is 150 min on TMDB and 172 on District.
