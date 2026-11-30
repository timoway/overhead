import { HOME } from "@/lib/config";
import { satListing, satTiles, type SatPayload } from "@/lib/satellite";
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
async function tilesReady(takenAt: number): Promise<number> {
  const template = satTiles(takenAt);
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

async function newest(): Promise<number | null> {
  const now = Date.now();
  const res = await fetch(satListing(iso(now - LOOK_BACK_MS), iso(now + 3600_000)), { headers: HEADERS, signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`NASA GIBS answered ${res.status}`);
  let best: { takenAt: number; ready: number } | null = null;
  for (const takenAt of listed(await res.text())) {
    const ready = await tilesReady(takenAt);
    if (ready === PROBES.length) return takenAt;
    if (!best || ready > best.ready) best = { takenAt, ready };
  }
  // Nothing complete in the last hour or so: a picture with a hole is still better than none, if most of it is there.
  return best && best.ready >= PROBES.length - 1 ? best.takenAt : null;
}

class NoPicture extends Error {}

/**
 * "No picture" is a failure, not an answer to remember: one network fault while probing reads as
 * missing tiles, and it must not replace a good picture. `cached` then serves the last good one.
 */
export function satelliteTime(): Promise<SatPayload> {
  return cached("satellite", FRESH_MS, KEEP_MS, async () => {
    const takenAt = await newest();
    if (takenAt === null) throw new NoPicture("No complete satellite picture");
    return { takenAt };
  }).catch((err: unknown) => {
    // With no earlier picture to fall back on, say so; the caption then reads "No satellite image right now".
    if (err instanceof NoPicture) return { takenAt: null };
    throw err;
  });
}
