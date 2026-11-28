import { destination } from "@/lib/geo";
import type { Aircraft, CellPayload, TrailPoint } from "@/lib/types";

/**
 * Live aircraft state for the browser. It is a plain mutable object, not React state:
 * the map reads it several times a second, and React only needs to know "something changed".
 */

const DROP_AFTER_MS = 50_000;
const MAX_EXTRAPOLATE_S = 25;
const TRAIL_MAX = 480;

export type Status = {
  /** Wall-clock ms of the last successful poll; 0 before the first one. */
  lastOk: number;
  error: string | null;
  stale: boolean;
  source: string;
};

type Listener = () => void;

const aircraft = new Map<string, Aircraft>();
/** hex → flat [tSec, lat, lon, alt, tSec, lat, lon, alt, …] */
const trails = new Map<string, number[]>();
const listeners = new Set<Listener>();
let version = 0;
/** Smallest observed (local clock − feed clock). The freshest response defines the true offset. */
let clockOffset = Number.POSITIVE_INFINITY;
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

  ingest(payload: CellPayload) {
    const received = Date.now();
    clockOffset = Math.min(clockOffset, received - payload.now);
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
      }
      aircraft.set(a.hex, a);
      pushTrail(a);
    }
    status = { lastOk: received, error: null, stale: Boolean(payload.stale), source: payload.source };
    prune();
    emit();
  },

  fail(message: string) {
    status = { ...status, error: message };
    prune();
    emit();
  },

  /** Feed-clock "now", in ms. */
  feedNow: () => Date.now() - (Number.isFinite(clockOffset) ? clockOffset : 0),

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

  trail(hex: string): TrailPoint[] {
    const flat = trails.get(hex);
    if (!flat) return [];
    const out: TrailPoint[] = [];
    for (let i = 0; i + 3 < flat.length; i += 4) {
      out.push([flat[i] ?? 0, flat[i + 1] ?? 0, flat[i + 2] ?? 0, flat[i + 3] ?? 0]);
    }
    return out;
  },

  /** Merge server-side history (older points) in front of what the browser has seen itself. */
  backfill(hex: string, pts: TrailPoint[]) {
    if (!pts.length) return;
    const mine = store.trail(hex);
    const firstMine = mine[0]?.[0] ?? Number.POSITIVE_INFINITY;
    const older = pts.filter((p) => p[0] < firstMine - 2);
    if (!older.length) return;
    const merged = [...older, ...mine].slice(-TRAIL_MAX);
    trails.set(hex, merged.flat());
    emit();
  },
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
  if (flat.length > TRAIL_MAX * 4) flat.splice(0, flat.length - TRAIL_MAX * 4);
}

function prune() {
  const now = store.feedNow();
  for (const [hex, a] of aircraft) {
    if (now - a.t > DROP_AFTER_MS) {
      aircraft.delete(hex);
      trails.delete(hex);
    }
  }
}
