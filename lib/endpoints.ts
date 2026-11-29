import { bearing, distanceNm } from "./geo.ts";
import type { FlightRoute, TrailPoint } from "./types.ts";

/**
 * Where a flight came from and where it is going, worked out from what the app has seen.
 *
 * Schedules are often wrong and private flights have none, but two things can be read
 * straight off the positions. A track that begins on the ground at an airport, or low and
 * climbing beside one, names the origin. An aircraft that is descending and pointed at an
 * airport within gliding reach is probably going there. The first is a fact about the past;
 * the second is a guess about the future, and each is labelled as what it is.
 *
 * Relative imports only, so the rules can be tested on their own.
 */

/** An airport as these rules need it. `size` is 3 for large, 2 for medium, 1 for small. */
export type Field = {
  code: string;
  name: string;
  city?: string;
  lat: number;
  lon: number;
  elev: number;
  size: number;
  /** Airlines fly here on a timetable. */
  airline?: boolean;
};

export type SeenOrigin = {
  field: Field;
  /** When it left the ground, or when it was first seen climbing out. Epoch seconds. */
  at: number;
  /** "ground": seen on the ground there first. "climb": first seen low and climbing beside it. */
  how: "ground" | "climb";
};

export type Destination = {
  field: Field;
  nm: number;
  /** "approach": low, close and lined up. "descent": coming down toward it, and may still turn. "landed": on the ground there. */
  phase: "approach" | "descent" | "landed";
};

const GROUND = -1;
const UNKNOWN = -9999;
/** A gap this long in a track means the app was not watching, or the aircraft landed and left again. */
const FLIGHT_GAP_S = 20 * 60;

function nearest(fields: Field[], lat: number, lon: number, withinNm: number, minSize = 1): { field: Field; nm: number } | null {
  let best: { field: Field; nm: number } | null = null;
  for (const field of fields) {
    if (field.size < minSize) continue;
    // A cheap box first: one degree of latitude is 60 NM.
    if (Math.abs(field.lat - lat) * 60 > withinNm) continue;
    const nm = distanceNm(lat, lon, field.lat, field.lon);
    if (nm <= withinNm && (!best || nm < best.nm)) best = { field, nm };
  }
  return best;
}

/** The part of a track that belongs to the flight in progress: everything after the last long gap. */
function thisFlight(trail: TrailPoint[]): TrailPoint[] {
  let from = 0;
  for (let i = 1; i < trail.length; i++) {
    if ((trail[i]?.[0] ?? 0) - (trail[i - 1]?.[0] ?? 0) > FLIGHT_GAP_S) from = i;
  }
  return trail.slice(from);
}

/** The airport this flight was seen to leave, if the track reaches back that far. */
export function seenOrigin(trail: TrailPoint[], fields: Field[]): SeenOrigin | null {
  const pts = thisFlight(trail);
  // The last moment on the ground before it flew.
  let lift = -1;
  for (let i = 0; i < pts.length - 1; i++) {
    if (pts[i]?.[3] === GROUND && pts[i + 1]?.[3] !== GROUND) lift = i;
  }
  const down = pts[lift];
  if (down) {
    const hit = nearest(fields, down[1], down[2], 3);
    return hit ? { field: hit.field, at: pts[lift + 1]?.[0] ?? down[0], how: "ground" } : null;
  }
  // Never seen on the ground: was the first sighting low, beside an airport, and on the way up?
  const first = pts[0];
  const later = pts[Math.min(pts.length - 1, 6)];
  if (!first || !later || first[3] === UNKNOWN || first[3] === GROUND || later[3] === UNKNOWN) return null;
  const hit = nearest(fields, first[1], first[2], 5);
  if (!hit) return null;
  const above = first[3] - hit.field.elev;
  return above < 2500 && later[3] - first[3] > 400 ? { field: hit.field, at: first[0], how: "climb" } : null;
}

export type Flying = { lat: number; lon: number; alt: number | null; gnd: boolean; trk?: number; vr?: number; gs?: number; mil?: boolean };

/** A military field, by its name. A civil aircraft pointed at one is almost always going somewhere beyond it. */
const SHARED = /Airport|Regional|Municipal|Civil|International|Metropolitan/;
const MILITARY = /Air Force|\bAFB\b|Naval|\bNAS\b|\bNOLF\b|Army|\bAAF\b|Air Reserve|National Guard|Joint Base|Marine Corps|Coast Guard/;

/**
 * Where it is probably going. Nothing is said for an aircraft in cruise or climbing: its
 * destination could be anywhere ahead.
 *
 * An `airliner` is held to airports with airline service until it is close in. That leaves few
 * candidates, so it may be pointed further off one: an arrival flies a downwind leg past its
 * airport, aimed at a smaller field beyond, and that field is not where it is going.
 */
export function likelyDestination(a: Flying, fields: Field[], airliner: boolean): Destination | null {
  if (a.gnd) {
    const hit = nearest(fields, a.lat, a.lon, 2);
    return hit ? { field: hit.field, nm: hit.nm, phase: "landed" } : null;
  }
  if (a.alt === null || a.trk === undefined || a.alt > 14_000) return null;
  // Level or climbing: not on its way down to anything yet.
  if ((a.vr ?? 0) > -250) return null;

  let best: (Destination & { score: number }) | null = null;
  for (const field of fields) {
    if (airliner && field.size < 2) continue;
    if (Math.abs(field.lat - a.lat) * 60 > 60) continue;
    const nm = distanceNm(a.lat, a.lon, field.lat, field.lon);
    if (airliner && !field.airline && nm > 15) continue;
    const above = a.alt - field.elev;
    if (above < 0) continue;
    // A normal descent covers about 3 NM for each 1,000 ft. Allow twice that, plus room to manoeuvre;
    // and not less than half of it, or the aircraft is too high to land there and will pass over.
    if (nm > (above / 1000) * 6 + 6 || nm < (above / 1000) * 1.5 - 2) continue;
    const off = Math.abs(((a.trk - bearing(a.lat, a.lon, field.lat, field.lon) + 540) % 360) - 180);
    // Far out it must be pointed nearly at the field; close in, a pattern or a base leg is allowed.
    if (off > (nm < 6 ? 70 : airliner ? 35 : 25)) continue;
    if (!a.mil && MILITARY.test(field.name) && !SHARED.test(field.name)) continue;
    // Pointing matters most, then closeness; a bigger airport wins a near tie.
    const score = off + nm * 0.8 - field.size * 4;
    if (!best || score < best.score) {
      const approach = above < 3500 && nm < 12 && off < 20;
      best = { field, nm, phase: approach ? "approach" : "descent", score };
    }
  }
  if (!best) return null;
  return { field: best.field, nm: best.nm, phase: best.phase };
}

/** When this flight was seen to touch down: the start of the run of ground points that ends its track. Epoch seconds. */
export function seenLanding(trail: TrailPoint[]): number | null {
  const pts = thisFlight(trail);
  let i = pts.length - 1;
  if (pts[i]?.[3] !== GROUND) return null;
  while (i > 0 && pts[i - 1]?.[3] === GROUND) i--;
  // Only a landing if it was flying before; otherwise it has simply been parked the whole time.
  return i > 0 ? (pts[i]?.[0] ?? null) : null;
}

/**
 * Is the aircraft plausibly flying this scheduled leg? Returns how far off the direct line
 * it is, in nautical miles (smaller is a better fit), or null when the leg does not fit.
 * Schedules are wrong often enough that drawing every one would put confident lines in the
 * wrong place.
 */
export function fit(leg: FlightRoute, a: Flying): number | null {
  const { origin: o, destination: d } = leg;
  const direct = distanceNm(o.lat, o.lon, d.lat, d.lon);
  const flown = distanceNm(o.lat, o.lon, a.lat, a.lon);
  const left = distanceNm(a.lat, a.lon, d.lat, d.lon);
  const detour = flown + left - direct;
  // Far off the line between the two airports.
  if (detour > Math.max(120, direct * 0.3)) return null;
  // En route, but pointed away from where the schedule says it is going.
  if (!a.gnd && a.trk !== undefined && flown > 40 && left > 40) {
    const off = Math.abs(((a.trk - bearing(a.lat, a.lon, d.lat, d.lon) + 540) % 360) - 180);
    // Weather and traffic bend a route by tens of degrees, not by this much.
    if (off > 75) return null;
  }
  return detour;
}

export type Place = { code: string; name: string; city?: string; lat: number; lon: number };

/** One end of a flight, and how the app knows it. */
export type End =
  | { kind: "scheduled" | "estimated" | "approach" | "here"; place: Place }
  | { kind: "seen" | "landed"; place: Place; at: number };

export type Ends = {
  from: End | null;
  to: End | null;
  /** The schedule leg behind a "scheduled" end, for its credit line. */
  schedule: FlightRoute | null;
  /** The origin the schedule lists, when the app saw the aircraft leave somewhere else. */
  contradicts: string | null;
  /** A schedule that was looked up and did not fit. Worth a line only when nothing else is known. */
  rejected: FlightRoute | null;
  flownNm: number | null;
  leftNm: number | null;
  /** Share of the trip done, only when both ends are firm. */
  done: number | null;
};

const same = (a: { lat: number; lon: number }, b: { lat: number; lon: number }) => distanceNm(a.lat, a.lon, b.lat, b.lon) < 3;
const placeOf = (x: { iata?: string; icao?: string; name: string; city?: string; lat: number; lon: number }): Place => ({
  code: x.iata ?? x.icao ?? "—",
  name: x.name,
  city: x.city,
  lat: x.lat,
  lon: x.lon,
});
const fieldPlace = (f: Field): Place => ({ code: f.code, name: f.name, city: f.city, lat: f.lat, lon: f.lon });

/**
 * Put together what the schedules say and what the app saw. What was seen beats what was
 * scheduled; an approach beats a schedule that names another airport; a weak estimate
 * never displaces a schedule that fits.
 */
export function resolveEnds(a: Flying, legs: FlightRoute[], seen: SeenOrigin | null, going: Destination | null, landedAt: number | null): Ends {
  // The leg that fits best; one that starts where the app saw it take off wins outright.
  let schedule: FlightRoute | null = null;
  let best = Infinity;
  for (const leg of legs) {
    const detour = fit(leg, a);
    if (detour === null) continue;
    // Two legs can both lie under the aircraft (out and back, or two flights through one hub):
    // the one it is pointed along wins.
    const off = a.gnd || a.trk === undefined ? 0 : Math.abs(((a.trk - bearing(a.lat, a.lon, leg.destination.lat, leg.destination.lon) + 540) % 360) - 180);
    const score = detour + off * 0.5 - (seen && same(leg.origin, seen.field) ? 1000 : 0);
    if (score < best) {
      best = score;
      schedule = leg;
    }
  }

  let from: End | null = null;
  if (seen) from = { kind: "seen", place: fieldPlace(seen.field), at: seen.at };
  else if (schedule) from = { kind: "scheduled", place: placeOf(schedule.origin) };
  else if (going?.phase === "landed" && landedAt === null) from = { kind: "here", place: fieldPlace(going.field) };

  let to: End | null = null;
  if (going?.phase === "landed" && landedAt !== null) to = { kind: "landed", place: fieldPlace(going.field), at: landedAt };
  else if (going?.phase === "approach" && !(schedule && same(schedule.destination, going.field))) to = { kind: "approach", place: fieldPlace(going.field) };
  else if (schedule) to = { kind: "scheduled", place: placeOf(schedule.destination) };
  else if (going?.phase === "descent") to = { kind: "estimated", place: fieldPlace(going.field) };

  const flownNm = from && from.kind !== "here" ? distanceNm(from.place.lat, from.place.lon, a.lat, a.lon) : null;
  const leftNm = to && to.kind !== "landed" ? distanceNm(a.lat, a.lon, to.place.lat, to.place.lon) : null;
  const firm = from !== null && from.kind !== "here" && to !== null && to.kind !== "estimated";
  const done = !firm ? null : to?.kind === "landed" ? 1 : flownNm !== null && leftNm !== null && flownNm + leftNm > 0 ? flownNm / (flownNm + leftNm) : null;

  return {
    from,
    to,
    schedule: from?.kind === "scheduled" || to?.kind === "scheduled" ? schedule : null,
    contradicts: seen && schedule && !same(schedule.origin, seen.field) ? placeOf(schedule.origin).code : null,
    rejected: !schedule && !from && !to ? (legs[0] ?? null) : null,
    flownNm,
    leftNm,
    done,
  };
}
