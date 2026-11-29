import * as sat from "satellite.js";
import { HOME } from "@/lib/config";
import { inShadow, sunDirection, type Vec } from "@/lib/sun";

/**
 * Where the International Space Station is, and when it next crosses the sky over home.
 * Positions come from its published orbit, propagated with SGP4 (satellite.js).
 * This module is loaded on demand, so the orbit maths stays out of the first page load.
 */

export type IssPass = {
  /** Rise above, and set below, MIN_ELEVATION as seen from home. Epoch ms. */
  start: number;
  end: number;
  /** Highest point of the pass: when, how high (degrees), and the ground point under the station. */
  peak: number;
  maxElevation: number;
  peakAt: [number, number];
  /** Compass bearings where it appears and disappears, degrees. */
  from: number;
  to: number;
  /** Why you can or cannot see it: the sky must be dark and the station still in sunlight. */
  sky: "visible" | "daylight" | "shadow";
  /** Ground track across the region, [lon, lat]. */
  track: [number, number][];
};

const MIN_ELEVATION = 10;
const SEARCH_MS = 5 * 24 * 3600_000;
const COARSE_MS = 30_000;
const FINE_MS = 5_000;
const TRACK_PAD_MS = 4 * 60_000;
const AU_KM = 149_597_870.7;
/** A pass counts as visible when the station is lit against a dark sky for at least this long. */
const VISIBLE_MS = 30_000;
const deg = sat.radiansToDegrees;

const observer = {
  latitude: sat.degreesToRadians(HOME.lat),
  longitude: sat.degreesToRadians(HOME.lon),
  height: 0,
};

export type Orbit = ReturnType<typeof sat.twoline2satrec>;
export const readOrbit = (line1: string, line2: string): Orbit => sat.twoline2satrec(line1, line2);

type Fix = { lon: number; lat: number; elevation: number; azimuth: number; eci: Vec; gmst: number };

function fix(orbit: Orbit, at: number): Fix | null {
  const date = new Date(at);
  const position = sat.propagate(orbit, date)?.position;
  // A decayed or broken orbit propagates to nothing.
  if (!position || typeof position !== "object") return null;
  const gmst = sat.gstime(date);
  const ground = sat.eciToGeodetic(position, gmst);
  const look = sat.ecfToLookAngles(observer, sat.eciToEcf(position, gmst));
  return {
    lon: sat.degreesLong(ground.longitude),
    lat: sat.degreesLat(ground.latitude),
    elevation: deg(look.elevation),
    azimuth: deg(look.azimuth),
    eci: position,
    gmst,
  };
}

/** The point on the ground under the station right now. */
export function groundPoint(orbit: Orbit, at: number): { lon: number; lat: number } | null {
  return fix(orbit, at);
}

function skyAt(at: number, f: Fix): IssPass["sky"] {
  const sun = sunDirection(at);
  const sunKm = { x: sun.x * AU_KM, y: sun.y * AU_KM, z: sun.z * AU_KM };
  const sunElevation = deg(sat.ecfToLookAngles(observer, sat.eciToEcf(sunKm, f.gmst)).elevation);
  // Civil twilight: before that the sky is too bright to pick out a moving point.
  if (sunElevation > -6) return "daylight";
  return inShadow(f.eci, sun) ? "shadow" : "visible";
}

/** Every pass over home in the next five days, soonest first. A pass already under way is included. */
export function passes(orbit: Orbit, now: number): IssPass[] {
  const out: IssPass[] = [];
  let rose: number | null = null;
  // Start on a fixed grid, so the same pass gets the same times however often it is searched for.
  const from = Math.floor((now - 10 * 60_000) / COARSE_MS) * COARSE_MS;
  for (let t = from; t < from + SEARCH_MS; t += COARSE_MS) {
    const up = (fix(orbit, t)?.elevation ?? -90) >= MIN_ELEVATION;
    if (up && rose === null) rose = t;
    if (!up && rose !== null) {
      const pass = refine(orbit, rose - COARSE_MS, t);
      if (pass && pass.end > now) out.push(pass);
      rose = null;
    }
  }
  return out;
}

/** Walk one pass in small steps for its exact rise, peak and set. */
function refine(orbit: Orbit, from: number, to: number): IssPass | null {
  let first: Fix | null = null;
  let last: Fix | null = null;
  let top: Fix | null = null;
  let start = 0;
  let end = 0;
  let peak = 0;
  let visibleMs = 0;
  for (let t = from; t <= to; t += FINE_MS) {
    const f = fix(orbit, t);
    if (!f || f.elevation < MIN_ELEVATION) continue;
    if (!first) {
      first = f;
      start = t;
    }
    last = f;
    end = t;
    if (!top || f.elevation > top.elevation) {
      top = f;
      peak = t;
    }
    // The station often rises lit and fades into the Earth's shadow part-way across the sky.
    if (skyAt(t, f) === "visible") visibleMs += FINE_MS;
  }
  if (!first || !last || !top) return null;
  const track: [number, number][] = [];
  for (let t = start - TRACK_PAD_MS; t <= end + TRACK_PAD_MS; t += 15_000) {
    const f = fix(orbit, t);
    if (f) track.push([f.lon, f.lat]);
  }
  return {
    start,
    end,
    peak,
    maxElevation: top.elevation,
    peakAt: [top.lon, top.lat],
    from: first.azimuth,
    to: last.azimuth,
    sky: visibleMs >= VISIBLE_MS ? "visible" : skyAt(peak, top),
    track,
  };
}
