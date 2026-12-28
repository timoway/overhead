import { destination } from "@/lib/geo";
import { mergeTrails } from "@/lib/trail";
import type { Aircraft, CellPayload, TrailPoint } from "@/lib/types";

/**
 * Live aircraft state for the browser. It is a plain mutable object, not React state:
 * the map reads it several times a second, and React only needs to know "something changed".
 */

const DROP_AFTER_MS = 50_000;
/**
 * A military aircraft is kept longer. Over open water a receiver hears one every few minutes,
 * and an icon at the last known place, drawn faint, says more than an empty sea.
 */
const DROP_MIL_AFTER_MS = 200_000;
/** Past this age a position is drawn faint and labelled with its age. */
export const OLD_AFTER_S = 60;
const MAX_EXTRAPOLATE_S = 25;
const TRAIL_MAX = 480;
/** The selected aircraft keeps its whole flight: about nine hours at one point every four seconds. */
const TRAIL_MAX_SELECTED = 8000;
/** A trail outlives the aircraft record: a coverage gap should not erase what was already seen. */
const TRAIL_KEEP_S = 45 * 60;
/** After a pause (hidden tab, sleeping laptop) every cell gets a chance to report before anything is dropped. */
const PAUSE_MS = 30_000;
const RESUME_GRACE_MS = 20_000;
const OFFSET_WINDOW_MS = 60_000;

export type Status = {
  /** Wall-clock ms of the last successful poll; 0 before the first one. */
  lastOk: number;
  error: string | null;
  stale: boolean;
  source: string;
};

type Listener = () => void;

const aircraft = new Map<string, Aircraft>();
/**
 * The server's history of the one aircraft last asked about. It is kept apart from the rolling
 * trail below, which holds under an hour: a whole flight would be pushed out of it point by point.
 */
let history: { hex: string; pts: TrailPoint[]; earlier: boolean } | null = null;
/** The selected aircraft: its trail is not capped at an hour and not swept away after a pause. */
let selected: string | null = null;
/** The aircraft being followed outside the cells: reports come a minute apart at times, so it is not dropped for silence. */
let held: string | null = null;
/** hex → flat [tSec, lat, lon, alt, tSec, lat, lon, alt, …] */
const trails = new Map<string, number[]>();
const listeners = new Set<Listener>();
let version = 0;
/**
 * (local clock − feed clock) for recent responses. The smallest one in the window is the true
 * offset: a cached response only ever makes the difference look larger. A window, not an
 * all-time minimum, so a stepped system clock corrects itself within a minute.
 */
let offsetSamples: { at: number; offset: number }[] = [];
let clockOffset = 0;
let lastIngest = 0;
let graceUntil = 0;
let lastTrailSweep = 0;
let status: Status = { lastOk: 0, error: null, stale: false, source: "" };

function emit() {
  version++;
  for (const l of listeners) l();
}

export const store = {
  subscribe(l: Listener) {
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  },
  version: () => version,
  status: () => status,
  all: () => aircraft,
  get: (hex: string) => aircraft.get(hex),
  size: () => aircraft.size,

  /**
   * `background` marks the slow poll a hidden tab keeps up for alerts. Its long gaps are
   * the normal pace, not a pause to recover from, so they must not hold off pruning.
   * `side` marks an answer that is not a cell's (the military list): it adds aircraft, but
   * the "Live" light and the pause rule go by the cells alone.
   */
  ingest(payload: CellPayload, background = false, side = false) {
    const received = Date.now();
    if (!background && !side && lastIngest && received - lastIngest > PAUSE_MS) {
      graceUntil = received + RESUME_GRACE_MS;
      offsetSamples = [];
    }
    if (!side) lastIngest = received;
    offsetSamples.push({ at: received, offset: received - payload.now });
    offsetSamples = offsetSamples.filter((x) => received - x.at <= OFFSET_WINDOW_MS);
    clockOffset = Math.min(...offsetSamples.map((x) => x.offset));
    for (const a of payload.ac) {
      const prev = aircraft.get(a.hex);
      // Cells overlap. Keep whichever report carries the newer position.
      if (prev && prev.t > a.t) continue;
      // The feed drops static fields now and then; keep what we already knew.
      if (prev) {
        a.fl ??= prev.fl;
        a.reg ??= prev.reg;
        a.type ??= prev.type;
        a.desc ??= prev.desc;
        a.op ??= prev.op;
        a.cat ??= prev.cat;
        a.yr ??= prev.yr;
        a.mil ??= prev.mil;
      }
      aircraft.set(a.hex, a);
      pushTrail(a);
    }
    if (!side) status = { lastOk: received, error: null, stale: Boolean(payload.stale), source: payload.source };
    prune();
    emit();
  },

  fail(message: string) {
    status = { ...status, error: message };
    prune();
    emit();
  },

  /** Feed-clock "now", in ms. */
  feedNow: () => Date.now() - clockOffset,

  /** Seconds since this aircraft's position was measured. */
  age(a: Aircraft): number {
    return Math.max(0, (store.feedNow() - a.t) / 1000);
  },

  /** Where the aircraft is right now, assuming it kept its last speed and track. [lon, lat] */
  position(a: Aircraft): [number, number] {
    if (a.gnd || a.gs === undefined || a.trk === undefined || a.gs < 40) return [a.lon, a.lat];
    const dt = Math.min(MAX_EXTRAPOLATE_S, store.age(a));
    if (dt <= 0.2) return [a.lon, a.lat];
    return destination(a.lat, a.lon, a.trk, (a.gs * dt) / 3600);
  },

  /** Everything known of this aircraft's track: what this tab recorded, and the server's history where it has one. */
  trail(hex: string): TrailPoint[] {
    const flat = trails.get(hex) ?? [];
    const out: TrailPoint[] = [];
    for (let i = 0; i + 3 < flat.length; i += 4) {
      out.push([flat[i] ?? 0, flat[i + 1] ?? 0, flat[i + 2] ?? 0, flat[i + 3] ?? 0]);
    }
    return history?.hex === hex ? mergeTrails(out, history.pts) : out;
  },

  /** The server's history of one flight: its earlier part, and any hole in what this tab recorded. */
  backfill(hex: string, pts: TrailPoint[], earlier = false) {
    if (!pts.length) return;
    // An answer without the earlier part (OpenSky resting) must not erase one that had it.
    const had = history?.hex === hex && history.earlier ? history.pts : null;
    history = had && !earlier ? { hex, pts: mergeTrails(pts, had), earlier: true } : { hex, pts, earlier };
    emit();
  },

  select(hex: string | null) {
    selected = hex;
  },
  hold(hex: string | null) {
    held = hex;
  },

  /** True when this aircraft's track reaches back before the app's own record, by way of OpenSky. */
  hasEarlier: (hex: string) => history?.hex === hex && history.earlier,
};

function pushTrail(a: Aircraft) {
  const tSec = Math.round(a.t / 1000);
  const altitude = a.gnd ? -1 : (a.alt ?? -9999);
  let flat = trails.get(a.hex);
  if (!flat) {
    flat = [];
    trails.set(a.hex, flat);
  }
  const n = flat.length;
  if (n >= 4) {
    const lastT = flat[n - 4] ?? 0;
    if (tSec - lastT < 4) return;
    if (flat[n - 3] === a.lat && flat[n - 2] === a.lon) return;
  }
  flat.push(tSec, a.lat, a.lon, altitude);
  const max = (a.hex === selected ? TRAIL_MAX_SELECTED : TRAIL_MAX) * 4;
  if (flat.length > max) flat.splice(0, flat.length - max);
}

function prune() {
  const wall = Date.now();
  if (wall < graceUntil) return;
  const now = store.feedNow();
  for (const [hex, a] of aircraft) {
    if (now - a.t > (a.mil ? DROP_MIL_AFTER_MS : DROP_AFTER_MS) && hex !== held) aircraft.delete(hex);
  }
  // Trails expire on their own clock, by the age of their newest point.
  if (wall - lastTrailSweep > 60_000) {
    lastTrailSweep = wall;
    const cutoff = now / 1000 - TRAIL_KEEP_S;
    for (const [hex, flat] of trails) {
      const newest = flat[flat.length - 4] ?? 0;
      if (newest < cutoff && !aircraft.has(hex) && hex !== selected) trails.delete(hex);
    }
  }
}
