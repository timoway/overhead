import { MISSIONS } from "@/lib/agencies";
import { isHelicopter, labelOf } from "@/lib/classify";
import { WATCH } from "@/lib/config";
import { QUIET_MS, blank, sight, type Memory } from "@/lib/flights";
import { fmtDistance, titleCase } from "@/lib/format";
import { bearing, compassPoint, distanceNm } from "@/lib/geo";
import { missionOf, type Mission } from "@/lib/mission";
import { store } from "@/lib/store";
import { sunElevation } from "@/lib/sun";
import { watchOwner } from "@/lib/watch";

/**
 * Watches the store for watched aircraft in the alert area and raises the alerts
 * lib/flights.ts calls for. The memory of who was last seen airborne is kept across
 * reloads, so opening the app twice does not alert twice.
 */

export type WatchAlert = {
  id: string;
  hex: string;
  kind: "takeoff" | "airborne";
  /** What the flight is probably for, read from the time of day and the kind of aircraft. */
  mission: Mission;
  label: string;
  owner: string;
  desc?: string;
  /** Distance and bearing from the centre of the watch area. */
  nm: number;
  brg: number;
  /** Wall-clock ms. */
  at: number;
};

/** Ignore records the store is only still holding on to. */
const FRESH_S = 90;
const SAVE_EVERY_MS = 30_000;
const KEY = "overhead-watch-seen";

const seen = new Map<string, Memory>();
let loaded = false;
let lastSave = 0;

function load() {
  loaded = true;
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, unknown>;
    for (const [hex, air] of Object.entries(raw)) {
      if (typeof air === "number") seen.set(hex, { ...blank(), air });
    }
  } catch {
    /* first visit, or private mode */
  }
}

function save(now: number) {
  lastSave = now;
  const out: Record<string, number> = {};
  for (const [hex, m] of seen) {
    if (now - m.air < QUIET_MS) out[hex] = m.air;
  }
  try {
    localStorage.setItem(KEY, JSON.stringify(out));
  } catch {
    /* private mode: the memory lasts until the tab closes */
  }
}

/** Look at the store as it is now; return the alerts that have just become due. */
export function scanWatch(now = Date.now()): WatchAlert[] {
  if (!loaded) load();
  const { area } = WATCH;
  const due: WatchAlert[] = [];
  for (const a of store.all().values()) {
    const owner = watchOwner(a);
    if (!owner || store.age(a) > FRESH_S) continue;
    let m = seen.get(a.hex);
    if (!m) {
      m = blank();
      seen.set(a.hex, m);
    }
    const nm = distanceNm(area.lat, area.lon, a.lat, a.lon);
    const kind = sight(m, { onGround: a.gnd, inArea: nm <= area.radiusNm, altFt: a.alt, climbFpm: a.vr ?? 0 }, now);
    if (!kind) continue;
    due.push({
      id: `${a.hex}-${now}`,
      hex: a.hex,
      kind,
      mission: missionOf(isHelicopter(a), sunElevation(now, a.lat, a.lon)),
      label: labelOf(a),
      owner,
      desc: a.desc ?? a.type,
      nm,
      brg: bearing(area.lat, area.lon, a.lat, a.lon),
      at: now,
    });
  }
  if (due.length || now - lastSave > SAVE_EVERY_MS) save(now);
  return due;
}

/** "Mosquito control · took off" */
export function alertTitle(al: WatchAlert): string {
  return `${WATCH.label} · ${al.kind === "takeoff" ? "took off" : "in the air"}`;
}

/** "9.2 NM N of SRQ" */
export function alertPlace(al: WatchAlert): string {
  return `${fmtDistance(al.nm)} ${compassPoint(al.brg)} of ${WATCH.area.code}`;
}

/**
 * The operating system's own notification, for when the app is not the window in front.
 * False when the browser refuses: some phone browsers only allow these from a service worker.
 */
export function systemNotify(title: string, body: string, tag: string, onOpen?: () => void): boolean {
  try {
    const n = new Notification(title, { body, tag: `overhead-${tag}`, icon: "/icons/icon-192.png" });
    n.onclick = () => {
      window.focus();
      onOpen?.();
      n.close();
    };
    return true;
  } catch {
    return false;
  }
}

/** The one-line description of an alert, as the system notification shows it. */
export function alertBody(al: WatchAlert): string {
  return [al.label, al.desc && titleCase(al.desc), al.owner, MISSIONS[al.mission].line, alertPlace(al)].filter(Boolean).join(" · ");
}
