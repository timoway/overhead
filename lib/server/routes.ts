import type { Airport, FlightRoute } from "@/lib/types";
import { USER_AGENT } from "@/lib/server/cached";

/**
 * Callsign → scheduled route, from adsbdb.com.
 * Routes are looked up only for the one aircraft a viewer selects, and remembered,
 * so this is a handful of requests an hour.
 */

const HIT_TTL_MS = 6 * 3600_000;
const MISS_TTL_MS = 3600_000;
const MAX_ENTRIES = 5000;

type Entry = { at: number; route: FlightRoute | null };
const g = globalThis as typeof globalThis & { __overheadRoutes?: Map<string, Entry> };
const cache = (g.__overheadRoutes ??= new Map<string, Entry>());

/**
 * adsbdb is a volunteer service. Lookups go out one at a time with a gap between them,
 * and when the line is long new ones are turned away. The route handler only asks for
 * callsigns it can see on the air, so nobody can use this server to lean on theirs.
 */
const GAP_MS = 400;
const MAX_WAITING = 8;
let line: Promise<unknown> = Promise.resolve();
let waiting = 0;

export class Busy extends Error {}

function inTurn<T>(fn: () => Promise<T>): Promise<T> {
  if (waiting >= MAX_WAITING) return Promise.reject(new Busy("Route lookups are busy"));
  waiting++;
  const mine = line.then(fn).finally(() => waiting--);
  line = mine.then(
    () => new Promise((r) => setTimeout(r, GAP_MS)),
    () => new Promise((r) => setTimeout(r, GAP_MS)),
  );
  return mine;
}

type Raw = Record<string, unknown>;

function airport(raw: unknown): Airport | null {
  const a = (raw ?? {}) as Raw;
  const lat = typeof a.latitude === "number" ? a.latitude : NaN;
  const lon = typeof a.longitude === "number" ? a.longitude : NaN;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
  return {
    iata: text(a.iata_code),
    icao: text(a.icao_code),
    name: text(a.name) ?? "Unknown airport",
    city: text(a.municipality),
    lat,
    lon,
  };
}

export async function lookupRoute(callsign: string): Promise<FlightRoute | null> {
  const hit = cache.get(callsign);
  if (hit && Date.now() - hit.at < (hit.route ? HIT_TTL_MS : MISS_TTL_MS)) return hit.route;
  return inTurn(() => fetchRoute(callsign));
}

async function fetchRoute(callsign: string): Promise<FlightRoute | null> {
  // Someone ahead in the line may have asked for the same flight.
  const hit = cache.get(callsign);
  if (hit && Date.now() - hit.at < (hit.route ? HIT_TTL_MS : MISS_TTL_MS)) return hit.route;

  const res = await fetch(`https://api.adsbdb.com/v0/callsign/${callsign}`, {
    headers: { "user-agent": USER_AGENT, accept: "application/json" },
    signal: AbortSignal.timeout(8000),
    cache: "no-store",
  });

  let route: FlightRoute | null = null;
  if (res.ok) {
    const body = (await res.json()) as { response?: { flightroute?: Raw } };
    const fr = body.response?.flightroute;
    const origin = airport(fr?.origin);
    const destination = airport(fr?.destination);
    if (fr && origin && destination) {
      const airline = (fr.airline ?? {}) as Raw;
      route = {
        callsign,
        airline: typeof airline.name === "string" ? airline.name : undefined,
        origin,
        destination,
      };
    }
  } else if (res.status !== 404) {
    // A real failure. Do not remember it as "no route".
    throw new Error(`adsbdb answered ${res.status}`);
  }

  if (cache.size >= MAX_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(callsign, { at: Date.now(), route });
  return route;
}
