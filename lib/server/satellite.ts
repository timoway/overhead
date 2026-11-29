import { SAT_KEYS, SAT_LAYERS, type SatKey, type SatPayload } from "@/lib/satellite";
import { USER_AGENT, cached } from "@/lib/server/cached";

/**
 * Asks NASA's tile service which pictures it holds, so the app can name the newest one and
 * say how old it is. The answer for a few hours is a few hundred bytes.
 */

const FRESH_MS = 5 * 60_000;
const KEEP_MS = 60 * 60_000;
const LOOK_BACK_MS = 8 * 3600_000;

const iso = (t: number) => new Date(t).toISOString().replace(/\.\d+Z$/, "Z");

async function newest(key: SatKey): Promise<number | null> {
  const { id, matrix } = SAT_LAYERS[key];
  const now = Date.now();
  const url = `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/1.0.0/${id}/default/${matrix}/all/${iso(now - LOOK_BACK_MS)}--${iso(now + 3600_000)}.xml`;
  const res = await fetch(url, { headers: { "user-agent": USER_AGENT }, signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`NASA GIBS answered ${res.status}`);
  // <Domain>start/end/PT10M,start/end/PT10M,…</Domain>: the last "end" is the newest picture.
  const domain = (await res.text()).match(/<Domain>([^<]*)<\/Domain>/)?.[1] ?? "";
  const end = domain.split(",").pop()?.split("/")[1];
  const at = end ? Date.parse(end) : NaN;
  return Number.isFinite(at) ? at : null;
}

export function satelliteTimes(): Promise<SatPayload> {
  return cached("satellite", FRESH_MS, KEEP_MS, async () => {
    const times = await Promise.all(SAT_KEYS.map(newest));
    return Object.fromEntries(SAT_KEYS.map((k, i) => [k, times[i] ?? null])) as SatPayload;
  });
}
