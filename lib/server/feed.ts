import { CELLS, CELL_RADIUS_NM, type Cell } from "@/lib/config";
import type { Aircraft, CellPayload, TrailPoint } from "@/lib/types";

/**
 * The only code that talks to the position feeds.
 *
 * adsb.fi asks for at most one request per second, personal use, with credit.
 * Three things keep us inside that no matter how many browsers are open:
 *   1. every upstream call goes through one queue with a 1.1 s gap,
 *   2. each cell is cached for a few seconds,
 *   3. concurrent requests for the same cell share one upstream call.
 */

const USER_AGENT = "overhead-flight-tracker/0.1 (personal, non-commercial)";
const MIN_GAP_MS = 1100;
const FRESH_MS = 4000;
const SERVE_STALE_MS = 60_000;
const UPSTREAM_TIMEOUT_MS = 9000;

const TRAIL_MAX_POINTS = 480;
const TRAIL_KEEP_MS = 45 * 60_000;
const TRAIL_MIN_STEP_S = 8;

type Feed = { name: string; url: (c: Cell) => string };

const FEEDS: Feed[] = [
  {
    name: "adsb.fi",
    url: (c) => `https://opendata.adsb.fi/api/v3/lat/${c.lat}/lon/${c.lon}/dist/${CELL_RADIUS_NM}`,
  },
  // Same wire format, much lower daily allowance. Used only when adsb.fi fails.
  {
    name: "adsb.lol",
    url: (c) => `https://api.adsb.lol/v2/point/${c.lat}/${c.lon}/${CELL_RADIUS_NM}`,
  },
];

type Trail = { pts: TrailPoint[]; seen: number };

type State = {
  queue: Promise<void>;
  lastCall: number;
  cache: Map<string, { at: number; payload: CellPayload }>;
  inflight: Map<string, Promise<CellPayload>>;
  trails: Map<string, Trail>;
  lastPrune: number;
};

// Survive hot reloads in development; in production this is one object per server instance.
const g = globalThis as typeof globalThis & { __overhead?: State };
const state: State = (g.__overhead ??= {
  queue: Promise.resolve(),
  lastCall: 0,
  cache: new Map(),
  inflight: new Map(),
  trails: new Map(),
  lastPrune: 0,
});

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Run `fn` no sooner than MIN_GAP_MS after the previous upstream call started. */
function throttled<T>(fn: () => Promise<T>): Promise<T> {
  const turn = state.queue.then(async () => {
    const wait = state.lastCall + MIN_GAP_MS - Date.now();
    if (wait > 0) await sleep(wait);
    state.lastCall = Date.now();
  });
  state.queue = turn;
  return turn.then(fn);
}

export function findCell(id: string): Cell | undefined {
  return CELLS.find((c) => c.id === id);
}

export async function getCell(cell: Cell): Promise<CellPayload> {
  const hit = state.cache.get(cell.id);
  if (hit && Date.now() - hit.at < FRESH_MS) return hit.payload;

  const pending = state.inflight.get(cell.id);
  if (pending) return pending;

  const job = refresh(cell).finally(() => state.inflight.delete(cell.id));
  state.inflight.set(cell.id, job);
  return job;
}

async function refresh(cell: Cell): Promise<CellPayload> {
  let lastError: unknown;
  for (const feed of FEEDS) {
    try {
      const raw = await throttled(() => fetchJson(feed.url(cell)));
      const payload = normalize(cell.id, feed.name, raw);
      state.cache.set(cell.id, { at: Date.now(), payload });
      recordTrails(payload);
      return payload;
    } catch (err) {
      lastError = err;
    }
  }
  const old = state.cache.get(cell.id);
  if (old && Date.now() - old.at < SERVE_STALE_MS) return { ...old.payload, stale: true };
  throw lastError instanceof Error ? lastError : new Error("All position feeds failed");
}

async function fetchJson(url: string): Promise<unknown> {
  const res = await fetch(url, {
    headers: { "user-agent": USER_AGENT, accept: "application/json" },
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`${new URL(url).host} answered ${res.status}`);
  return res.json();
}

/* ------------------------------------------------------------------ */
/* Normalising readsb JSON into the slim shape the browser needs.      */
/* ------------------------------------------------------------------ */

type Raw = Record<string, unknown>;

const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const str = (v: unknown): string | undefined => {
  if (typeof v !== "string") return undefined;
  const s = v.trim();
  return s ? s : undefined;
};
const round = (n: number, places: number) => {
  const f = 10 ** places;
  return Math.round(n * f) / f;
};

function sourceOf(type: unknown): Aircraft["src"] {
  const t = typeof type === "string" ? type : "";
  if (t.startsWith("adsb")) return "adsb";
  if (t.startsWith("mlat")) return "mlat";
  if (t.startsWith("tisb")) return "tisb";
  if (t.startsWith("adsr")) return "adsr";
  return "other";
}

function normalize(cellId: string, source: string, raw: unknown): CellPayload {
  const body = (raw ?? {}) as Raw;
  const list = Array.isArray(body.ac) ? body.ac : Array.isArray(body.aircraft) ? body.aircraft : null;
  if (!list) throw new Error(`${source} sent an unexpected payload`);
  const now = num(body.now) ?? Date.now();
  // readsb reports `now` in ms; older aggregators used seconds.
  const nowMs = now < 1e11 ? now * 1000 : now;

  const ac: Aircraft[] = [];
  for (const item of list as Raw[]) {
    const lat = num(item.lat);
    const lon = num(item.lon);
    const hex = str(item.hex);
    if (lat === undefined || lon === undefined || !hex) continue;

    const cat = str(item.category);
    // C-categories are service vehicles and fixed obstacles, not aircraft.
    if (cat?.startsWith("C")) continue;

    const seenPos = num(item.seen_pos) ?? 0;
    if (seenPos > 60) continue;

    const gnd = item.alt_baro === "ground";
    const alt = gnd ? 0 : (num(item.alt_baro) ?? num(item.alt_geom) ?? null);
    const trk = num(item.track) ?? num(item.true_heading) ?? num(item.calc_track) ?? num(item.mag_heading);
    const vr = num(item.baro_rate) ?? num(item.geom_rate);
    const gs = num(item.gs);
    const flags = num(item.dbFlags) ?? 0;
    const emergency = str(item.emergency);

    const a: Aircraft = {
      hex: hex.toLowerCase(),
      alt: alt === null ? null : Math.round(alt),
      gnd,
      lat: round(lat, 5),
      lon: round(lon, 5),
      t: Math.round(nowMs - seenPos * 1000),
      src: sourceOf(item.type),
    };
    const fl = str(item.flight);
    if (fl) a.fl = fl;
    const reg = str(item.r);
    if (reg) a.reg = reg;
    const type = str(item.t);
    if (type) a.type = type;
    const desc = str(item.desc);
    if (desc) a.desc = desc;
    const op = str(item.ownOp);
    if (op) a.op = op;
    const yr = str(item.year);
    if (yr && yr !== "0000") a.yr = yr;
    if (cat) a.cat = cat;
    if (gs !== undefined) a.gs = Math.round(gs);
    if (trk !== undefined) a.trk = round(trk, 1);
    if (vr !== undefined) a.vr = Math.round(vr);
    const sqk = str(item.squawk);
    if (sqk) a.sqk = sqk;
    const sel = num(item.nav_altitude_mcp);
    if (sel !== undefined) a.sel = Math.round(sel);
    if (flags & 1) a.mil = true;
    if (emergency && emergency !== "none") a.emg = emergency;
    ac.push(a);
  }

  return { cell: cellId, now: nowMs, source, ac };
}

/* ------------------------------------------------------------------ */
/* Trails: a short rolling history per aircraft, kept in memory.       */
/* Best effort: it only grows while somebody has the map open, and a   */
/* server restart clears it. The browser keeps its own copy as well.   */
/* ------------------------------------------------------------------ */

function recordTrails(payload: CellPayload) {
  const wall = Date.now();
  for (const a of payload.ac) {
    const tSec = Math.round(a.t / 1000);
    const altitude = a.gnd ? -1 : (a.alt ?? -9999);
    let trail = state.trails.get(a.hex);
    if (!trail) {
      trail = { pts: [], seen: wall };
      state.trails.set(a.hex, trail);
    }
    trail.seen = wall;
    const last = trail.pts[trail.pts.length - 1];
    if (last) {
      if (tSec - last[0] < TRAIL_MIN_STEP_S) continue;
      if (last[1] === a.lat && last[2] === a.lon) continue;
    }
    trail.pts.push([tSec, a.lat, a.lon, altitude]);
    if (trail.pts.length > TRAIL_MAX_POINTS) trail.pts.splice(0, trail.pts.length - TRAIL_MAX_POINTS);
  }

  if (wall - state.lastPrune > 60_000) {
    state.lastPrune = wall;
    for (const [hex, trail] of state.trails) {
      if (wall - trail.seen > TRAIL_KEEP_MS) state.trails.delete(hex);
    }
  }
}

export function getTrail(hex: string): TrailPoint[] {
  return state.trails.get(hex.toLowerCase())?.pts ?? [];
}
