import { cached, USER_AGENT } from "@/lib/server/cached";
import { fromWaypoints } from "@/lib/trail";
import type { TrailPoint } from "@/lib/types";

/**
 * The flight so far, from the OpenSky Network's live track.
 *
 * This app only records an aircraft while somebody has the map open, so a flight selected
 * near the end of its trip has a few minutes of track and no take-off. OpenSky's receivers
 * heard the rest. Its track is a list of waypoints from the take-off to now.
 *
 * An anonymous caller gets about a hundred tracks a day. So: one request per aircraft per
 * ten minutes, one request at a time, and when OpenSky says "enough" or does not answer,
 * nothing more is asked for an hour. The app then draws what it recorded itself.
 *
 * OpenSky does not answer cloud hosts at all: from Vercel every request timed out, in every
 * region (checked Sunday 2026-11-29). So a deployment there does not ask, and this works
 * where the server runs on an ordinary connection, such as `npm start` at home.
 */

const FRESH_MS = 10 * 60_000;
const KEEP_MS = 30 * 60_000;
const GAP_MS = 1000;
const REST_MS = 60 * 60_000;
const FEET = 3.28084;

const REACHABLE = !process.env.VERCEL;

const MAX_WAITING = 4;

let line: Promise<unknown> = Promise.resolve();
let waiting = 0;
let restUntil = 0;

/** Not asked, or asked and turned away. Thrown, never returned, so `cached` keeps the track it already has. */
class Resting extends Error {}

function rest(why: string): never {
  restUntil = Date.now() + REST_MS;
  console.warn(`[history] OpenSky ${why}; no flight history for an hour`);
  throw new Resting(why);
}

type Waypoint = [time: number, lat: number | null, lon: number | null, baroM: number | null, track: number | null, onGround: boolean];

async function ask(hex: string): Promise<TrailPoint[]> {
  if (Date.now() < restUntil) throw new Resting("resting");
  const res = await fetch(`https://opensky-network.org/api/tracks/all?icao24=${hex}&time=0`, {
    headers: { "user-agent": USER_AGENT, accept: "application/json" },
    signal: AbortSignal.timeout(8000),
    cache: "no-store",
  }).catch(() => null);
  if (!res) rest("did not answer");
  // Not an aircraft OpenSky is hearing right now.
  if (res.status === 404) return [];
  if (res.status === 429 || res.status === 403) rest(`answered ${res.status}`);
  if (!res.ok) throw new Error(`OpenSky answered ${res.status}`);
  const body = (await res.json()) as { path?: Waypoint[] };
  const pts: TrailPoint[] = [];
  for (const [t, lat, lon, baroM, , onGround] of body.path ?? []) {
    if (typeof t !== "number" || typeof lat !== "number" || typeof lon !== "number") continue;
    pts.push([t, lat, lon, onGround ? -1 : typeof baroM === "number" ? Math.round(baroM * FEET) : -9999]);
  }
  return fromWaypoints(pts);
}

/** Never throws: no history is an ordinary answer. */
export function flightHistory(hex: string): Promise<TrailPoint[]> {
  if (!REACHABLE) return Promise.resolve([]);
  return cached(`history:${hex}`, FRESH_MS, KEEP_MS, () => {
    if (Date.now() < restUntil || waiting >= MAX_WAITING) return Promise.reject(new Resting("not asked"));
    waiting++;
    const mine = line.then(() => ask(hex)).finally(() => waiting--);
    line = mine.then(
      () => new Promise((r) => setTimeout(r, GAP_MS)),
      () => new Promise((r) => setTimeout(r, GAP_MS)),
    );
    return mine;
  }).catch((err: unknown) => {
    if (!(err instanceof Resting)) console.warn("[history]", err instanceof Error ? err.message : err);
    return [];
  });
}
