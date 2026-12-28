import { CELLS, CELL_RADIUS_NM, OPS, inBox, type Cell } from "@/lib/config";
import type { Aircraft, CellPayload, TrailPoint } from "@/lib/types";
import { USER_AGENT } from "@/lib/server/cached";

/**
 * The only code that talks to the position feeds.
 *
 * adsb.fi asks for at most one request per second, personal use, with credit.
 * Three things keep us inside that no matter how many browsers are open:
 *   1. every upstream call goes through one queue with a 1.1 s gap,
 *   2. each cell is cached for a few seconds,
 *   3. concurrent requests for the same cell share one upstream call.
 */

const MIN_GAP_MS = 1100;
const FRESH_MS = 6000;
/** A payload from the fallback feed is kept much longer, because that feed has a small daily allowance. */
const FALLBACK_FRESH_MS = 30_000;
const FALLBACK_DAILY_BUDGET = 400;
/** After this many failures in a row the primary feed is left alone for a while. */
const PRIMARY_TRIP_AFTER = 2;
const PRIMARY_REST_MS = [30_000, 60_000, 120_000, 300_000];
const SERVE_STALE_MS = 60_000;
const UPSTREAM_TIMEOUT_MS = 9000;

/**
 * One aircraft looked up by address, for a viewer following it outside the cells. Each is its
 * own upstream call, so there are few: three aircraft at a time, each asked at most every ten seconds.
 * That is under a third of a request a second at the worst, and the cells keep the rest.
 */
const FOLLOW_FRESH_MS = 10_000;
const FOLLOW_MAX = 3;
const FOLLOW_IDLE_MS = 90_000;
const FOLLOW_REST_MS = 10 * 60_000;

/**
 * Every military aircraft the feed knows, in one call, for the water the cells do not reach.
 * Asked at most every ten seconds, and only while a viewer has military aircraft switched on.
 * Out there receivers are few and a position can be minutes old, so an older one is let through.
 */
const MIL_FRESH_MS = 10_000;
export const MIL_MAX_AGE_S = 180;

const TRAIL_MAX_POINTS = 480;
const TRAIL_KEEP_MS = 45 * 60_000;
const TRAIL_MIN_STEP_S = 10;

type Feed = { name: string; url: (c: Cell) => string };

const PRIMARY: Feed = {
  name: "adsb.fi",
  url: (c) => `https://opendata.adsb.fi/api/v3/lat/${c.lat}/lon/${c.lon}/dist/${CELL_RADIUS_NM}`,
};
// Same wire format, a few hundred requests a day. A bridge for short outages, nothing more.
const FALLBACK: Feed = {
  name: "adsb.lol",
  url: (c) => `https://api.adsb.lol/v2/point/${c.lat}/${c.lon}/${CELL_RADIUS_NM}`,
};

type Trail = { pts: TrailPoint[]; seen: number };

type State = {
  queue: Promise<void>;
  lastCall: number;
  cache: Map<string, { at: number; ttl: number; payload: CellPayload }>;
  primary: { failures: number; restUntil: number; trips: number };
  fallback: { day: string; used: number };
  inflight: Map<string, Promise<CellPayload>>;
  trails: Map<string, Trail>;
  lastPrune: number;
  follows: Map<string, { at: number; asked: number; payload?: CellPayload }>;
  followRestUntil: number;
};

// Survive hot reloads in development; in production this is one object per server instance.
// Defaults are merged in, so a hot reload that adds a field does not meet an older object without it.
const g = globalThis as typeof globalThis & { __overhead?: Partial<State> };
const state: State = (g.__overhead = {
  queue: Promise.resolve(),
  lastCall: 0,
  cache: new Map(),
  primary: { failures: 0, restUntil: 0, trips: 0 },
  fallback: { day: "", used: 0 },
  inflight: new Map(),
  trails: new Map(),
  lastPrune: 0,
  follows: new Map(),
  followRestUntil: 0,
  ...g.__overhead,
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
  if (hit && Date.now() - hit.at < hit.ttl) return hit.payload;

  const pending = state.inflight.get(cell.id);
  if (pending) return pending;

  const job = refresh(cell).finally(() => state.inflight.delete(cell.id));
  state.inflight.set(cell.id, job);
  return job;
}

async function refresh(cell: Cell): Promise<CellPayload> {
  const errors: string[] = [];
  const store = (feed: Feed, raw: unknown, ttl: number, stale: boolean): CellPayload => {
    const payload = normalize(cell.id, feed.name, raw);
    if (stale) payload.stale = true;
    state.cache.set(cell.id, { at: Date.now(), ttl, payload });
    recordTrails(payload);
    return payload;
  };

  // Primary feed, unless it has just failed repeatedly and is being left alone.
  if (Date.now() >= state.primary.restUntil) {
    try {
      const raw = await throttled(() => fetchJson(PRIMARY.url(cell)));
      state.primary = { failures: 0, restUntil: 0, trips: 0 };
      return store(PRIMARY, raw, FRESH_MS, false);
    } catch (err) {
      errors.push(messageOf(err));
      const p = state.primary;
      p.failures++;
      if (p.failures >= PRIMARY_TRIP_AFTER) {
        const rest = PRIMARY_REST_MS[Math.min(p.trips, PRIMARY_REST_MS.length - 1)] ?? 300_000;
        p.restUntil = Date.now() + rest;
        p.trips++;
        p.failures = 0;
      }
    }
  } else {
    errors.push(`${PRIMARY.name} is resting after repeated failures`);
  }

  // Fallback feed, inside a daily budget. Its payloads are flagged so the page says "Delayed".
  const today = new Date().toISOString().slice(0, 10);
  if (state.fallback.day !== today) state.fallback = { day: today, used: 0 };
  if (state.fallback.used < FALLBACK_DAILY_BUDGET) {
    state.fallback.used++;
    try {
      const raw = await throttled(() => fetchJson(FALLBACK.url(cell)));
      return store(FALLBACK, raw, FALLBACK_FRESH_MS, true);
    } catch (err) {
      errors.push(messageOf(err));
    }
  } else {
    errors.push(`${FALLBACK.name} daily budget is spent`);
  }

  const old = state.cache.get(cell.id);
  if (old && Date.now() - old.at < SERVE_STALE_MS) return { ...old.payload, stale: true };
  throw new Error(errors.join("; "));
}

const messageOf = (err: unknown) => (err instanceof Error ? err.message : "request failed");

/**
 * Military aircraft inside the operations box, in the shape of a cell answer. Primary feed
 * only, like a followed aircraft: the fallback's daily allowance is for the map.
 */
export async function getMilitary(): Promise<CellPayload> {
  const key = "mil";
  const hit = state.cache.get(key);
  if (hit && Date.now() - hit.at < hit.ttl) return hit.payload;
  const pending = state.inflight.get(key);
  if (pending) return pending;

  const old = () => {
    const kept = state.cache.get(key);
    return kept && Date.now() - kept.at < SERVE_STALE_MS ? kept.payload : null;
  };
  const job = (async () => {
    try {
      if (Date.now() < state.primary.restUntil) throw new Error(`${PRIMARY.name} is resting after repeated failures`);
      const raw = await throttled(() => fetchJson("https://opendata.adsb.fi/api/v2/mil"));
      const payload = normalize(key, PRIMARY.name, raw, MIL_MAX_AGE_S);
      payload.ac = payload.ac.filter((a) => inBox(OPS.bounds, a.lat, a.lon));
      // The list is the feed's own "military" list, whatever flag each record carries.
      for (const a of payload.ac) a.mil = true;
      state.cache.set(key, { at: Date.now(), ttl: MIL_FRESH_MS, payload });
      recordTrails(payload);
      return payload;
    } catch (err) {
      const kept = old();
      if (kept) return kept;
      throw err;
    }
  })().finally(() => state.inflight.delete(key));
  state.inflight.set(key, job);
  return job;
}

/** Too many aircraft are being followed, or the feed has told us to stop. Try again shortly. */
export class Busy extends Error {}

/**
 * One aircraft, wherever it is, in the shape of a cell answer; `ac` is empty when the feed
 * does not hear it. Primary feed only: the fallback's small daily allowance is for the map.
 * The caller has already checked the viewer may ask for this address.
 */
export async function getAircraft(hex: string): Promise<CellPayload> {
  const now = Date.now();
  const mine = state.follows.get(hex);
  if (mine?.payload && now - mine.at < FOLLOW_FRESH_MS) {
    mine.asked = now;
    return mine.payload;
  }
  const key = `hex:${hex}`;
  const pending = state.inflight.get(key);
  if (pending) return pending;

  for (const [k, f] of state.follows) if (now - f.asked > FOLLOW_IDLE_MS) state.follows.delete(k);
  if (!state.follows.has(hex) && state.follows.size >= FOLLOW_MAX) throw new Busy("Too many aircraft are being followed");
  if (now < state.followRestUntil) throw new Busy(`${PRIMARY.name} asked us to slow down`);
  // Takes its place among the three before the answer comes.
  state.follows.set(hex, { at: mine?.at ?? 0, asked: now, payload: mine?.payload });

  const job = throttled(() => fetchJson(`https://opendata.adsb.fi/api/v2/hex/${hex}`))
    .then((raw) => {
      const payload = normalize("follow", PRIMARY.name, raw);
      state.follows.set(hex, { at: Date.now(), asked: Date.now(), payload });
      recordTrails(payload);
      return payload;
    })
    .catch((err: unknown) => {
      // The alarm for the kill condition: a refusal from the feed on a day with follows.
      console.warn(`[follow] ${hex}: ${messageOf(err)}`);
      if (/answered (429|403)/.test(messageOf(err))) state.followRestUntil = Date.now() + FOLLOW_REST_MS;
      throw err;
    })
    .finally(() => state.inflight.delete(key));
  state.inflight.set(key, job);
  return job;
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

export function normalize(cellId: string, source: string, raw: unknown, maxAgeS = 60): CellPayload {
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
    // Six hex digits, or the same with a tilde for aircraft that have no ICAO address of their own.
    if (lat === undefined || lon === undefined || !hex || !/^~?[0-9a-f]{6}$/i.test(hex)) continue;

    const cat = str(item.category);
    // C-categories are service vehicles and fixed obstacles, not aircraft.
    if (cat?.startsWith("C")) continue;

    const seenPos = num(item.seen_pos) ?? 0;
    if (seenPos > maxAgeS) continue;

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
