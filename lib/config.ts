/** Everything that makes this tracker "about" one place lives here. */

export const HOME = {
  /** Centroid of ZIP 34293. A neighbourhood, not an address. */
  name: "Venice, Florida",
  short: "Venice",
  lat: 27.045,
  lon: -82.4,
  /** Forecast hours and pass times are shown on this clock, wherever the viewer is. */
  tz: "America/New_York",
} as const;

/** The feed answers "aircraft within N nautical miles of a point", capped at 250. */
export const CELL_RADIUS_NM = 250;

export type Cell = { id: string; name: string; lat: number; lon: number };

/** Eight overlapping circles: six cover the US Southeast, two cover Cuba and the water around it. */
export const CELLS: readonly Cell[] = [
  { id: "fl", name: "Florida peninsula", lat: HOME.lat, lon: HOME.lon },
  { id: "ga", name: "Georgia and Alabama", lat: 33.3, lon: -83.5 },
  { id: "gulf", name: "Gulf Coast", lat: 30.6, lon: -89.6 },
  { id: "car", name: "Carolinas", lat: 35.0, lon: -78.6 },
  { id: "tn", name: "Tennessee Valley", lat: 35.9, lon: -87.4 },
  { id: "bah", name: "Bahamas and the Straits", lat: 24.6, lon: -76.9 },
  { id: "cubw", name: "Western Cuba and the Yucatán Channel", lat: 21.3, lon: -84.5 },
  { id: "cube", name: "Eastern Cuba and the Windward Passage", lat: 20.0, lon: -76.5 },
];

/** Where the cells are, and so where traffic is shown: [west, south, east, north]. */
export const REGION_BOUNDS: [number, number, number, number] = [-99, 15, -67, 42];

/** The map will not pan outside this box: North America, so a flight can be followed to the far coast. */
export const MAP_BOUNDS: [number, number, number, number] = [-172, 5, -48, 74];

export const INITIAL_VIEW = { center: [HOME.lon, HOME.lat] as [number, number], zoom: 6.3 };

/**
 * Military aircraft are shown beyond the circles as well, from one request that lists every
 * aircraft the feed marks as military. Boxes are [west, south, east, north].
 */
export const OPS = {
  label: "Cuba and the Caribbean",
  /** Where a military aircraft is shown: the Gulf, the Caribbean and the western Atlantic. */
  bounds: [-98, 8, -58, 37] as Box4,
  /** Where the console's list looks: around Cuba, north to Tampa Bay, where the tankers come from. */
  focus: [-90, 15, -70, 28.6] as Box4,
  /** What "Show the area" puts on the map: Tampa Bay down to Jamaica. */
  view: [-88.5, 16.8, -72.5, 28.6] as Box4,
} as const;

export type Box4 = readonly [number, number, number, number];

export const inBox = (b: Box4, lat: number, lon: number) => lon >= b[0] && lon <= b[2] && lat >= b[1] && lat <= b[3];

/** Range rings drawn around home, in nautical miles. */
export const RANGE_RINGS_NM = [10, 25, 50, 100] as const;

/**
 * The watch list: aircraft worth an alert, and the area the alert covers.
 * The area is a circle around Sarasota Bradenton International. 45 NM reaches the bases
 * of the neighbours as well as Manatee and Sarasota counties: Hillsborough's in Tampa to
 * the north and Charlotte's at Punta Gorda to the south-east, both about 40 NM out. An
 * alert is for a take-off, so the circle has to hold the place the aircraft leaves from.
 */
export const WATCH = {
  label: "Mosquito control",
  area: { code: "SRQ", name: "Sarasota Bradenton", lat: 27.3954, lon: -82.5544, radiusNm: 45 },
} as const;

export const CREDITS = {
  positions: { label: "adsb.fi", href: "https://adsb.fi/" },
  /** Shown instead while the fallback feed is answering. */
  positionsFallback: { label: "adsb.lol", href: "https://adsb.lol/" },
  routes: { label: "adsbdb", href: "https://www.adsbdb.com/" },
  routesToo: { label: "adsb.lol", href: "https://www.adsb.lol/" },
  /** The part of a selected flight from before anyone had the map open. */
  history: { label: "OpenSky Network", href: "https://opensky-network.org/" },
  airports: { label: "OurAirports", href: "https://ourairports.com/" },
  weather: { label: "Open-Meteo", href: "https://open-meteo.com/" },
  orbits: { label: "CelesTrak", href: "https://celestrak.org/" },
  satellite: { label: "NASA GIBS / ESDIS", href: "https://www.earthdata.nasa.gov/engage/open-data-services-software/earthdata-developer-portal/gibs-api" },
} as const;
