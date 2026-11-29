import { HOME } from "@/lib/config";
import { SAT_KEYS, SAT_LAYERS, satTiles, type SatKey, type SatPayload } from "@/lib/satellite";
import { USER_AGENT, cached } from "@/lib/server/cached";

/**
 * Finds the newest satellite picture that can actually be drawn, so the app can name it in
 * every tile address and say how old it is.
 *
 * NASA's tile service lists a picture before all of its tiles exist, and now and then a
 * picture never gets some of them. So the list is only where the search starts: the app
 * asks for the tiles around home, newest picture first, and takes the first picture that
 * has them all. Seen on 2026-11-29: of six listed pictures, the two newest had no tiles
 * yet and two older ones each lacked one tile over Florida.
 */

const FRESH_MS = 5 * 60_000;
const KEEP_MS = 60 * 60_000;
const LOOK_BACK_MS = 8 * 3600_000;
const STEP_MS = 10 * 60_000;
/** How many pictures to try before settling for the least incomplete one. */
const TRIES = 8;
const HEADERS = { "user-agent": USER_AGENT };

const iso = (t: number) => new Date(t).toISOString().replace(/\.\d+Z$/, "Z");

/** The tiles a viewer looking at home will be shown: the one over home at two zooms, and its neighbours. */
function tileAt(z: number, dx = 0, dy = 0): string {
  const x = Math.floor(((HOME.lon + 180) / 360) * 2 ** z) + dx;
  const y = Math.floor(((1 - Math.asinh(Math.tan((HOME.lat * Math.PI) / 180)) / Math.PI) / 2) * 2 ** z) + dy;
  return `${z}/${y}/${x}`;
}
const PROBES = [tileAt(6), tileAt(7), tileAt(7, 0, -1), tileAt(7, 1, 0), tileAt(7, 0, 1)];

/** The times the service lists, newest first. `<Domain>start/end/PT10M,start/end/PT10M,…</Domain>` */
function listed(xml: string): number[] {
  const out: number[] = [];
  const spans = (xml.match(/<Domain>([^<]*)<\/Domain>/)?.[1] ?? "").split(",").reverse();
  for (const span of spans) {
    const [start, end] = span.split("/").map((v) => Date.parse(v));
    if (start === undefined || end === undefined || !Number.isFinite(start) || !Number.isFinite(end)) continue;
    for (let t = end; t >= start && out.length < TRIES; t -= STEP_MS) out.push(t);
    if (out.length >= TRIES) break;
  }
  return out;
}

/** How many of the probe tiles this picture has. */
async function tilesReady(key: SatKey, takenAt: number): Promise<number> {
  const template = satTiles(key, takenAt);
  const found = await Promise.all(
    PROBES.map(async (tile) => {
      try {
        const res = await fetch(template.replace("{z}/{y}/{x}", tile), { headers: HEADERS, signal: AbortSignal.timeout(8000) });
        await res.body?.cancel();
        return res.ok;
      } catch {
        return false;
      }
    }),
  );
  return found.filter(Boolean).length;
}

async function newest(key: SatKey): Promise<number | null> {
  const { id, matrix } = SAT_LAYERS[key];
  const now = Date.now();
  const url = `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/1.0.0/${id}/default/${matrix}/all/${iso(now - LOOK_BACK_MS)}--${iso(now + 3600_000)}.xml`;
  const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`NASA GIBS answered ${res.status}`);
  let best: { takenAt: number; ready: number } | null = null;
  for (const takenAt of listed(await res.text())) {
    const ready = await tilesReady(key, takenAt);
    if (ready === PROBES.length) return takenAt;
    if (!best || ready > best.ready) best = { takenAt, ready };
  }
  // Nothing complete in the last hour or so: a picture with a hole is still better than none, if most of it is there.
  return best && best.ready >= PROBES.length - 1 ? best.takenAt : null;
}

export function satelliteTimes(): Promise<SatPayload> {
  return cached("satellite", FRESH_MS, KEEP_MS, async () => {
    const times = await Promise.all(SAT_KEYS.map(newest));
    return Object.fromEntries(SAT_KEYS.map((k, i) => [k, times[i] ?? null])) as SatPayload;
  });
}
