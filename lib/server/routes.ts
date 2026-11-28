import type { Airport, FlightRoute } from "@/lib/types";

/**
 * Callsign → scheduled route, from adsbdb.com.
 * Routes are looked up only for the one aircraft a viewer selects, and remembered,
 * so this is a handful of requests an hour.
 */

const USER_AGENT = "overhead-flight-tracker/0.1 (personal, non-commercial)";
const HIT_TTL_MS = 6 * 3600_000;
const MISS_TTL_MS = 3600_000;
const MAX_ENTRIES = 5000;

type Entry = { at: number; route: FlightRoute | null };
const g = globalThis as typeof globalThis & { __overheadRoutes?: Map<string, Entry> };
const cache = (g.__overheadRoutes ??= new Map<string, Entry>());

export const CALLSIGN_RE = /^[A-Z0-9]{3,8}$/;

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
