import type { Field } from "@/lib/endpoints";

/**
 * The airports the map already draws, as a list the origin and destination rules can search.
 * It is the same file the map loads, so the browser fetches it once.
 */
let pending: Promise<Field[]> | null = null;

type Feature = { geometry: { coordinates: [number, number] }; properties: { code?: string; icao?: string; name?: string; city?: string; elev?: number; size?: number; airline?: number } };

export function loadFields(): Promise<Field[]> {
  pending ??= fetch("/data/airports.geojson")
    .then((r) => (r.ok ? (r.json() as Promise<{ features: Feature[] }>) : Promise.reject(new Error(String(r.status)))))
    .then((body) =>
      body.features.map(({ geometry, properties: p }) => ({
        code: p.code ?? p.icao ?? "—",
        name: p.name ?? "Airport",
        city: p.city,
        lon: geometry.coordinates[0],
        lat: geometry.coordinates[1],
        elev: p.elev ?? 0,
        size: p.size ?? 1,
        airline: p.airline === 1,
      })),
    )
    .catch((err) => {
      // Try again on the next selection rather than remembering the failure.
      pending = null;
      throw err;
    });
  return pending;
}
