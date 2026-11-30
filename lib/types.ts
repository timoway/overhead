/** One aircraft as the browser receives it. Field names are short because there are thousands per poll. */
export type Aircraft = {
  hex: string;
  /** Callsign as broadcast, trimmed. */
  fl?: string;
  /** Registration ("tail number"). */
  reg?: string;
  /** ICAO type designator, e.g. B738. */
  type?: string;
  /** Type description, e.g. "BOEING 737-800". */
  desc?: string;
  /** Registered owner or operator. */
  op?: string;
  yr?: string;
  /** ADS-B emitter category, A1..A7, B1..B7. */
  cat?: string;
  /** Barometric altitude in feet; null when unknown. */
  alt: number | null;
  gnd: boolean;
  /** Ground speed, knots. */
  gs?: number;
  /** Track over ground, degrees true. */
  trk?: number;
  /** Vertical rate, feet per minute. */
  vr?: number;
  sqk?: string;
  /** Altitude selected on the autopilot panel, feet. */
  sel?: number;
  lat: number;
  lon: number;
  /** When the position was measured, epoch ms on the feed's clock. */
  t: number;
  src: "adsb" | "mlat" | "tisb" | "adsr" | "other";
  mil?: true;
  /** Emergency state if the crew has declared one. */
  emg?: string;
};

export type CellPayload = {
  cell: string;
  /** Feed clock, epoch ms. */
  now: number;
  source: string;
  stale?: true;
  ac: Aircraft[];
};

export type Airport = {
  iata?: string;
  icao?: string;
  name: string;
  city?: string;
  lat: number;
  lon: number;
};

/** One leg a schedule lists for a callsign. A multi-stop flight number gives one of these per leg. */
export type FlightRoute = {
  callsign: string;
  airline?: string;
  origin: Airport;
  destination: Airport;
  /** Which schedule said so. */
  source: "adsbdb" | "adsb.lol";
};

/** Every leg either schedule lists; the browser keeps the one the aircraft is actually flying. */
export type RoutePayload = { routes: FlightRoute[] };

/** [epoch seconds, lat, lon, altitude ft (-1 = on ground, -9999 = unknown)] */
export type TrailPoint = [number, number, number, number];
/**
 * `history`: the points include the earlier part of the flight, from OpenSky.
 * `follow`: a token to keep asking for this aircraft after it leaves the cells.
 */
export type TrailPayload = { pts: TrailPoint[]; history?: boolean; follow?: string };
