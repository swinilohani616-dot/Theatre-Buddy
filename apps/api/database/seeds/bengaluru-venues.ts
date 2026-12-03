/**
 * Which screens of each real Bengaluru cinema the catalog sells, their seat classes, price
 * bands and the films each screen rotates through. Cinema identity, address and position come
 * from the snapshot (seeds/bengaluru-catalog.json); layouts from bengaluru-layouts.ts.
 *
 * At most four representative screens per cinema are modelled. Class names follow each chain's
 * booking-site naming (PVR Classic / Prime / Recliner, INOX Silver / Gold / Recliner,
 * single-screen stalls and balcony). Prices are researched weekday / weekend bands in rupees,
 * GST included: the premium-format range (₹600–1,000) and Director's Cut (~₹900, "upwards of
 * ₹700") are SOURCED; per-class values within those ranges, and all standard-audi and
 * single-screen prices, are ASSUMED typical 2025-26 Bengaluru prices (see the research file).
 *
 * Programmes: films listed by District for that cinema on 4–6 Dec 2026 are SOURCED; where the
 * listing showed no films we picked from the confirmed Bengaluru releases (ASSUMED).
 */
import type { ShowFormat, VenueType } from '@theatre-buddy/contracts';
import type { PriceBand } from './bengaluru-pricing.js';

export interface SeatClass {
  code: string;
  name: string;
  colorHex: string;
}

export interface HallDefinition {
  /** As booking sites name the screen. */
  name: string;
  formats: ShowFormat[];
  /** Price band per seat class code used in the layout. */
  prices: Record<string, PriceBand>;
  /** Film slugs (snapshot) the screen rotates through. */
  programme: string[];
}

export interface VenueDefinition {
  /** Snapshot cinema id. */
  cinemaId: string;
  venueType: VenueType;
  singleScreen: boolean;
  description: string;
  classes: SeatClass[];
  halls: HallDefinition[];
  /** The demo manager account manages this cinema. */
  managed?: boolean;
}

const C = {
  CLASSIC: { code: 'CLASSIC', name: 'Classic', colorHex: '#B9B0C4' },
  PRIME: { code: 'PRIME', name: 'Prime', colorHex: '#B4485F' },
  RECLINER: { code: 'RECLINER', name: 'Recliner', colorHex: '#4FA8A0' },
  SILVER: { code: 'SILVER', name: 'Silver', colorHex: '#A7B0BE' },
  GOLD: { code: 'GOLD', name: 'Gold', colorHex: '#C9A14A' },
  GOLD_RECLINER: { code: 'GOLD_RECLINER', name: 'Gold Recliner', colorHex: '#C9A14A' },
  LUXE_RECLINER: { code: 'LUXE_RECLINER', name: 'Luxe Recliner', colorHex: '#8E6BBF' },
  INSIGNIA_RECLINER: { code: 'INSIGNIA_RECLINER', name: 'Insignia Recliner', colorHex: '#8E6BBF' },
  VIP_RECLINER: { code: 'VIP_RECLINER', name: 'VIP Recliner', colorHex: '#8E6BBF' },
  SEAT_4DX: { code: 'SEAT_4DX', name: '4DX', colorHex: '#5B8DEF' },
  FRONT_STALL: { code: 'FRONT_STALL', name: 'Front Stall', colorHex: '#9C95A8' },
  REAR_STALL: { code: 'REAR_STALL', name: 'Rear Stall', colorHex: '#B9B0C4' },
  BALCONY: { code: 'BALCONY', name: 'Balcony', colorHex: '#D08C5A' },
} satisfies Record<string, SeatClass>;

const band = (weekday: number, weekend: number): PriceBand => ({ weekday, weekend });

const F = {
  ramayana: 'ramayana-2026',
  eetha: 'eetha-2026',
  maatrubhumi: 'maatrubhumi-may-war-rest-in-peace-2026',
  vrushakarma: 'vrushakarma-2026',
  aliasRukmini: 'alias-rukmini-2026',
  train: 'train-2026',
  makkalKaavalan: 'makkal-kaavalan-2026',
  mayan: 'mayan-beyond-the-shadows-2026',
  hailMary: 'hail-mary-2026',
  lakshmiputhra: 'lakshmiputhra-2026',
  deviMahathme: 'devi-mahathme-2026',
  hungerGames: 'the-hunger-games-sunrise-on-the-reaping-2026',
  wildwood: 'wildwood-2026',
} as const;

export const BENGALURU_VENUES: VenueDefinition[] = [
  {
    cinemaId: 'pvr-nexus-koramangala',
    venueType: 'CINEMA',
    singleScreen: false,
    description:
      'PVR INOX multiplex in Nexus (formerly Forum) Mall with an IMAX hall, a 4DX hall and GOLD luxury recliners. Bookable here: IMAX, Audi 1, 4DX and GOLD.',
    classes: [C.CLASSIC, C.PRIME, C.RECLINER, C.GOLD_RECLINER, C.SEAT_4DX],
    managed: true,
    halls: [
      {
        name: 'IMAX',
        formats: ['IMAX'],
        prices: { PRIME: band(450, 650), RECLINER: band(750, 950) },
        programme: [F.ramayana], // SOURCED: Ramayana IMAX 3D listed (other IMAX titles are re-runs)
      },
      {
        name: 'Audi 1',
        formats: ['2D', '3D'],
        prices: { CLASSIC: band(250, 330), PRIME: band(300, 400), RECLINER: band(550, 700) },
        programme: [F.ramayana, F.maatrubhumi, F.aliasRukmini, F.train, F.hailMary, F.vrushakarma],
      },
      {
        name: '4DX',
        formats: ['4DX'],
        prices: { SEAT_4DX: band(650, 850) },
        programme: [F.ramayana, F.wildwood], // SOURCED: 4DX listings
      },
      {
        name: 'GOLD',
        formats: ['2D'],
        prices: { GOLD_RECLINER: band(800, 1100) },
        programme: [F.eetha, F.maatrubhumi, F.makkalKaavalan, F.mayan], // Eetha, Maatrubhumi SOURCED
      },
    ],
  },
  {
    cinemaId: 'pvr-superplex-forum-kanakapura',
    venueType: 'CINEMA',
    singleScreen: false,
    description:
      'Twelve-screen PVR Superplex in Forum South Bengaluru with ICE side-wall panels, 4DX, the P[XL] large format and three LUXE recliner audis. Bookable here: ICE, 4DX, P[XL] and LUXE 1.',
    classes: [C.CLASSIC, C.PRIME, C.RECLINER, C.LUXE_RECLINER, C.SEAT_4DX],
    halls: [
      {
        name: 'ICE',
        formats: ['2D', '3D'],
        prices: { CLASSIC: band(350, 450), PRIME: band(400, 520), RECLINER: band(650, 850) },
        programme: [F.ramayana, F.eetha, F.vrushakarma, F.makkalKaavalan],
      },
      {
        name: '4DX',
        formats: ['4DX'],
        prices: { SEAT_4DX: band(650, 850) },
        programme: [F.ramayana, F.hungerGames], // SOURCED: 4DX-3D Ramayana, 4DX-2D Hunger Games
      },
      {
        name: 'P[XL]',
        formats: ['2D', '3D'],
        prices: { PRIME: band(400, 550), RECLINER: band(650, 850) },
        programme: [F.ramayana, F.maatrubhumi, F.lakshmiputhra, F.hailMary],
      },
      {
        name: 'LUXE 1',
        formats: ['2D', '3D'],
        prices: { LUXE_RECLINER: band(700, 950) },
        programme: [F.eetha, F.deviMahathme, F.aliasRukmini, F.train, F.mayan],
      },
    ],
  },
  {
    cinemaId: 'inox-mantri-square',
    venueType: 'CINEMA',
    singleScreen: false,
    description:
      'INOX multiplex on the third floor of Mantri Square with an IMAX hall and laser-projection audis. Bookable here: IMAX and a LASER audi.',
    classes: [C.SILVER, C.GOLD, C.RECLINER],
    halls: [
      {
        name: 'IMAX',
        formats: ['IMAX'],
        prices: { SILVER: band(400, 550), GOLD: band(500, 700), RECLINER: band(800, 1000) },
        programme: [F.ramayana],
      },
      {
        name: 'LASER Audi',
        formats: ['2D', '3D'],
        prices: { SILVER: band(230, 300), GOLD: band(280, 380), RECLINER: band(500, 650) },
        programme: [
          F.eetha,
          F.deviMahathme,
          F.makkalKaavalan,
          F.aliasRukmini,
          F.maatrubhumi,
          F.vrushakarma,
          F.train,
        ],
      },
    ],
  },
  {
    cinemaId: 'pvr-orion-mall',
    venueType: 'CINEMA',
    singleScreen: false,
    description:
      'PVR multiplex in Orion Mall at Brigade Gateway, screens of 100–300 seats with last-row recliners. Bookable here: Audi 1 and Audi 2.',
    classes: [C.CLASSIC, C.PRIME, C.RECLINER],
    halls: [
      {
        name: 'Audi 1',
        formats: ['2D', '3D'],
        prices: { CLASSIC: band(220, 300), PRIME: band(280, 380), RECLINER: band(500, 650) },
        programme: [F.ramayana, F.maatrubhumi], // SOURCED: District FAQ
      },
      {
        name: 'Audi 2',
        formats: ['2D', '3D'],
        prices: { CLASSIC: band(200, 280), PRIME: band(260, 350), RECLINER: band(480, 620) },
        programme: [F.eetha, F.vrushakarma], // SOURCED: District FAQ
      },
    ],
  },
  {
    cinemaId: 'inox-megaplex-mall-of-asia',
    venueType: 'CINEMA',
    singleScreen: false,
    description:
      'Fourteen-screen INOX Megaplex in Phoenix Mall of Asia with three INSIGNIA luxury audis, ScreenX and MX4D. Bookable here: INSIGNIA 1 and Audi 1.',
    classes: [C.SILVER, C.GOLD, C.RECLINER, C.INSIGNIA_RECLINER],
    halls: [
      {
        name: 'INSIGNIA 1',
        formats: ['2D', '3D'],
        prices: { INSIGNIA_RECLINER: band(800, 1100) },
        programme: [F.eetha, F.ramayana, F.hungerGames],
      },
      {
        name: 'Audi 1',
        formats: ['2D', '3D'],
        prices: { SILVER: band(230, 300), GOLD: band(280, 380), RECLINER: band(500, 650) },
        programme: [F.maatrubhumi, F.vrushakarma, F.aliasRukmini, F.ramayana],
      },
    ],
  },
  {
    cinemaId: 'pvr-directors-cut-rex-walk',
    venueType: 'CINEMA',
    singleScreen: false,
    description:
      "PVR Director's Cut at Forum Rex Walk: five all-recliner audis (243 seats) with leather recliners, in-seat dining and 4K laser projection. Bookable here: Audi 1 and Audi 2.",
    classes: [C.RECLINER],
    halls: [
      {
        name: 'Audi 1',
        formats: ['2D', '3D'],
        prices: { RECLINER: band(800, 1000) },
        programme: [F.ramayana, F.eetha, F.hungerGames],
      },
      {
        name: 'Audi 2',
        formats: ['2D', '3D'],
        prices: { RECLINER: band(800, 1000) },
        programme: [F.maatrubhumi, F.wildwood, F.eetha],
      },
    ],
  },
  {
    cinemaId: 'cinepolis-vip-lulu-global-mall',
    venueType: 'CINEMA',
    singleScreen: false,
    description:
      'The VIP wing of Cinépolis at Lulu Global Mall: all-recliner audis with in-seat service. Bookable here: VIP 1.',
    classes: [C.VIP_RECLINER],
    halls: [
      {
        name: 'VIP 1',
        formats: ['2D', '3D'],
        prices: { VIP_RECLINER: band(700, 950) },
        programme: [F.ramayana, F.eetha, F.maatrubhumi, F.train], // SOURCED: District FAQ
      },
    ],
  },
  {
    cinemaId: 'pvr-vr-whitefield',
    venueType: 'CINEMA',
    singleScreen: false,
    description:
      'PVR multiplex on the third floor of VR Bengaluru, Whitefield. Bookable here: Audi 1.',
    classes: [C.CLASSIC, C.PRIME, C.RECLINER],
    halls: [
      {
        name: 'Audi 1',
        formats: ['2D', '3D'],
        prices: { CLASSIC: band(230, 300), PRIME: band(290, 380), RECLINER: band(520, 680) },
        programme: [F.ramayana, F.eetha, F.vrushakarma], // SOURCED: District FAQ
      },
    ],
  },
  {
    cinemaId: 'santosh-gandhinagar',
    venueType: 'CINEMA',
    singleScreen: true,
    description:
      "A classic 1970s single screen on K.G. Road in Gandhinagar, Bengaluru's old cinema district, with Kannada-first programming, stalls and a balcony.",
    classes: [C.FRONT_STALL, C.REAR_STALL, C.BALCONY],
    halls: [
      {
        name: 'Screen 1',
        formats: ['2D'],
        prices: {
          FRONT_STALL: band(100, 120),
          REAR_STALL: band(150, 170),
          BALCONY: band(180, 200),
        },
        // District listed a Kannada title outside this catalog; Kannada releases assumed.
        programme: [F.lakshmiputhra, F.ramayana, F.deviMahathme],
      },
    ],
  },
  {
    cinemaId: 'kamakhya-banashankari',
    venueType: 'CINEMA',
    singleScreen: true,
    description:
      'An upgraded neighbourhood single screen in Banashankari with 4K projection, Dolby Atmos and 3D.',
    classes: [C.GOLD, C.BALCONY],
    halls: [
      {
        name: 'Screen 1',
        formats: ['2D', '3D'],
        prices: { GOLD: band(120, 150), BALCONY: band(180, 200) },
        programme: [F.vrushakarma, F.ramayana, F.lakshmiputhra], // Vrushakarma SOURCED
      },
    ],
  },
];
