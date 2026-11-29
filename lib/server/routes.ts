import type { Airport, FlightRoute } from "@/lib/types";
import { USER_AGENT } from "@/lib/server/cached";

/**
 * Callsign → the routes two volunteer schedules list for it.
 *
 * Neither schedule is reliable alone: airlines reuse flight numbers, and each list goes stale
 * in its own places. adsbdb gives one origin and destination. adsb.lol's open route data also
 * knows multi-stop flight numbers (DEN-FAT-LAS), which become one leg each. The browser gets
 * every leg and keeps the one the aircraft is actually flying.
 *
 * Routes are looked up only for the one aircraft a viewer selects, and remembered.
 */

const HIT_TTL_MS = 6 * 3600_000;
const MISS_TTL_MS = 3600_000;
const MAX_ENTRIES = 5000;

type Entry = { at: number; routes: FlightRoute[] };
const g = globalThis as typeof globalThis & { __overheadRoutes?: Map<string, Entry> };
const cache = (g.__overheadRoutes ??= new Map<string, Entry>());
const fresh = (e: Entry | undefined): e is Entry => e !== undefined && Date.now() - e.at < (e.routes.length ? HIT_TTL_MS : MISS_TTL_MS);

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
const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
const HEADERS = { "user-agent": USER_AGENT, accept: "application/json" };

/** An airport from either source, whatever it calls its fields. Null without a usable position. */
function airport(raw: unknown): Airport | null {
  const a = (raw ?? {}) as Raw;
  const lat = [a.latitude, a.lat].find((v) => typeof v === "number");
  const lon = [a.longitude, a.lon].find((v) => typeof v === "number");
  if (typeof lat !== "number" || typeof lon !== "number" || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  return {
    iata: text(a.iata_code) ?? text(a.iata),
    icao: text(a.icao_code) ?? text(a.icao),
    name: text(a.name) ?? "Unknown airport",
    city: text(a.municipality) ?? text(a.location),
    lat,
    lon,
  };
}

export async function lookupRoutes(callsign: string): Promise<FlightRoute[]> {
  const hit = cache.get(callsign);
  if (fresh(hit)) return hit.routes;
  return inTurn(() => fetchRoutes(callsign));
}

/** A JSON answer, or null for "never heard of it". Anything else is a failure worth knowing about. */
async function ask(url: string, who: string): Promise<Raw | null> {
  const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(8000), cache: "no-store" });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`${who} answered ${res.status}`);
  return (await res.json()) as Raw;
}

async function fetchRoutes(callsign: string): Promise<FlightRoute[]> {
  // Someone ahead in the line may have asked for the same flight.
  const hit = cache.get(callsign);
  if (fresh(hit)) return hit.routes;

  const [first, second] = await Promise.allSettled([
    ask(`https://api.adsbdb.com/v0/callsign/${callsign}`, "adsbdb"),
    // Filed under the first two letters of the airline code.
    ask(`https://vrs-standing-data.adsb.lol/routes/${callsign.slice(0, 2)}/${callsign}.json`, "adsb.lol"),
  ]);
  // Both down is a real failure. Do not remember it as "no route".
  if (first.status === "rejected" && second.status === "rejected") throw first.reason;

  const routes: FlightRoute[] = [];
  let airline: string | undefined;
  if (first.status === "fulfilled" && first.value) {
    const fr = (first.value.response as Raw | undefined)?.flightroute as Raw | undefined;
    const origin = airport(fr?.origin);
    const destination = airport(fr?.destination);
    airline = text((fr?.airline as Raw | undefined)?.name);
    if (origin && destination) routes.push({ callsign, airline, origin, destination, source: "adsbdb" });
  }
  if (second.status === "fulfilled" && second.value) {
    const stops = (Array.isArray(second.value._airports) ? second.value._airports : []).map(airport);
    for (let i = 0; i + 1 < stops.length && i < 6; i++) {
      const origin = stops[i];
      const destination = stops[i + 1];
      if (origin && destination) routes.push({ callsign, airline, origin, destination, source: "adsb.lol" });
    }
  }

  if (cache.size >= MAX_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(callsign, { at: Date.now(), routes });
  return routes;
}
