import { labelOf } from "@/lib/classify";
import { WATCH } from "@/lib/config";
import { fmtDistance, titleCase } from "@/lib/format";
import { bearing, compassPoint, distanceNm } from "@/lib/geo";
import { store } from "@/lib/store";
import { watchOwner } from "@/lib/watch";

/**
 * Raises one alert per flight when a watched aircraft is airborne inside the watch area.
 *
 * "Per flight" is the hard part. Low-flying helicopters drop in and out of receiver coverage,
 * so an aircraft only counts as a new flight after it has not been seen airborne in the area
 * for QUIET_MS. That memory is kept across reloads, so opening the app twice does not alert twice.
 */

export type WatchAlert = {
  id: string;
  hex: string;
  /** "takeoff" only when we saw it on the ground first, or caught it low and climbing. */
  kind: "takeoff" | "airborne";
  label: string;
  owner: string;
  desc?: string;
  /** Distance and bearing from the centre of the watch area. */
  nm: number;
  brg: number;
  /** Wall-clock ms. */
  at: number;
};

const QUIET_MS = 20 * 60_000;
const GROUND_MEMORY_MS = 10 * 60_000;
/** Ignore records the store is only still holding on to. */
const FRESH_S = 90;
const SAVE_EVERY_MS = 30_000;
const KEY = "overhead-watch-seen";

type Seen = { air: number; ground: number };
const seen = new Map<string, Seen>();
let loaded = false;
let lastSave = 0;

function load() {
  loaded = true;
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, unknown>;
    for (const [hex, air] of Object.entries(raw)) {
      if (typeof air === "number") seen.set(hex, { air, ground: 0 });
    }
  } catch {
    /* first visit, or private mode */
  }
}

function save(now: number) {
  lastSave = now;
  const out: Record<string, number> = {};
  for (const [hex, s] of seen) {
    if (now - s.air < QUIET_MS) out[hex] = s.air;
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
    let s = seen.get(a.hex);
    if (!s) {
      s = { air: 0, ground: 0 };
      seen.set(a.hex, s);
    }
    if (a.gnd) {
      s.ground = now;
      continue;
    }
    const nm = distanceNm(area.lat, area.lon, a.lat, a.lon);
    if (nm > area.radiusNm) continue;
    if (now - s.air > QUIET_MS) {
      const fromGround = now - s.ground < GROUND_MEMORY_MS;
      const lowAndClimbing = a.alt !== null && a.alt < 600 && (a.vr ?? 0) > 100;
      due.push({
        id: `${a.hex}-${now}`,
        hex: a.hex,
        kind: fromGround || lowAndClimbing ? "takeoff" : "airborne",
        label: labelOf(a),
        owner,
        desc: a.desc ?? a.type,
        nm,
        brg: bearing(area.lat, area.lon, a.lat, a.lon),
        at: now,
      });
    }
    s.air = now;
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

/** The operating system's own notification, for when the app is not the window in front. */
export function systemNotify(al: WatchAlert, onOpen: () => void) {
  try {
    const body = [al.label, al.desc && titleCase(al.desc), al.owner, alertPlace(al)].filter(Boolean).join(" · ");
    const n = new Notification(alertTitle(al), { body, tag: `overhead-${al.hex}`, icon: "/icons/icon-192.png" });
    n.onclick = () => {
      window.focus();
      onOpen();
      n.close();
    };
  } catch {
    /* Some phone browsers only allow this from a service worker. The alert inside the app still shows. */
  }
}
