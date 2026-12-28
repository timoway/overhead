import { CELLS, CELL_RADIUS_NM, WATCH, type Cell } from "@/lib/config";
import { distanceNm } from "@/lib/geo";
import { store } from "@/lib/store";
import type { CellPayload } from "@/lib/types";

export type Box = { west: number; south: number; east: number; north: number };

const HOME_CELL = CELLS[0] as Cell;

export type Point = { lat: number; lon: number };

/** The cell whose centre is nearest a point, if the point is inside any cell at all. */
export function cellOf(p: Point): Cell | null {
  let best: Cell | null = null;
  let bestNm = CELL_RADIUS_NM;
  for (const c of CELLS) {
    const nm = distanceNm(c.lat, c.lon, p.lat, p.lon);
    if (nm <= bestNm) {
      best = c;
      bestNm = nm;
    }
  }
  return best;
}

/** True when a point is inside a cell with room to spare, so the cell polls will keep reporting an aircraft there. */
export function wellInside(p: Point, marginNm = 15): boolean {
  return CELLS.some((c) => distanceNm(c.lat, c.lon, p.lat, p.lon) <= CELL_RADIUS_NM - marginNm);
}

/**
 * Cells whose circle touches the visible map, plus the home cell (so "nearest to home" always
 * works) and the cell holding the selected aircraft (so it is not dropped just because you panned away).
 */
export function cellsFor(box: Box | null, focus: Point | null = null): Cell[] {
  const wanted = new Set<string>([HOME_CELL.id]);
  if (box) {
    for (const c of CELLS) {
      const lat = Math.min(box.north, Math.max(box.south, c.lat));
      const lon = Math.min(box.east, Math.max(box.west, c.lon));
      if (distanceNm(c.lat, c.lon, lat, lon) <= CELL_RADIUS_NM) wanted.add(c.id);
    }
  }
  const focused = focus && cellOf(focus);
  if (focused) wanted.add(focused.id);
  const cells = CELLS.filter((c) => wanted.has(c.id));
  if (!box) return cells;
  // Start each cycle nearest the middle of the screen.
  const midLat = (box.north + box.south) / 2;
  const midLon = (box.east + box.west) / 2;
  return cells.sort(
    (a, b) => distanceNm(a.lat, a.lon, midLat, midLon) - distanceNm(b.lat, b.lon, midLat, midLon),
  );
}

/** The one cell a hidden tab keeps polling for alerts: the cell nearest the watch area. */
const WATCH_CELL = cellOf(WATCH.area) ?? HOME_CELL;

/** Sleep, but wake at once when the tab is shown or hidden: the pace differs on each side. */
const pause = (ms: number) =>
  new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(id);
      document.removeEventListener("visibilitychange", done);
      resolve();
    };
    const id = setTimeout(done, ms);
    document.addEventListener("visibilitychange", done);
  });

const IDLE_AFTER_MS = 3 * 60_000;
/** Browsers hold a hidden tab's timers to about one a minute anyway. */
const BACKGROUND_GAP_MS = 60_000;

/**
 * Poll the wanted cells in rotation until `stop()` is called.
 *
 * Pace: one cell every 2 s, or every 6 s when only one cell is wanted. After three minutes
 * without any input the pace drops to a third. A hidden tab does not poll at all, unless
 * `wantsBackground()` says alerts are on: then it polls the watch area's cell once a minute.
 * The server enforces the real upstream limit; this keeps an idle tab from leaning on it.
 */
export function startPolling(
  getBox: () => Box | null,
  getFocus: () => Point | null = () => null,
  wantsBackground: () => boolean = () => false,
): () => void {
  let stopped = false;
  let turn = 0;
  let failures = 0;
  let lastInput = Date.now();

  const onInput = () => {
    lastInput = Date.now();
  };
  const inputEvents = ["pointerdown", "pointermove", "keydown", "wheel", "touchstart"] as const;
  for (const name of inputEvents) window.addEventListener(name, onInput, { passive: true });

  const waitVisible = () =>
    new Promise<void>((resolve) => {
      if (!document.hidden) return resolve();
      const on = () => {
        if (!document.hidden) {
          document.removeEventListener("visibilitychange", on);
          resolve();
        }
      };
      document.addEventListener("visibilitychange", on);
    });

  (async () => {
    while (!stopped) {
      const background = document.hidden;
      if (background && !wantsBackground()) {
        await waitVisible();
        continue;
      }
      const cells = background ? [WATCH_CELL] : cellsFor(getBox(), getFocus());
      const cell = cells[turn++ % cells.length] ?? HOME_CELL;
      const started = Date.now();
      try {
        const res = await fetch(`/api/cells/${cell.id}`);
        if (!res.ok) {
          const body = (await res.json().catch(() => null)) as { error?: string } | null;
          throw new Error(body?.error ?? `Server answered ${res.status}`);
        }
        const payload = (await res.json()) as CellPayload;
        if (stopped) break;
        store.ingest(payload, background);
        failures = 0;
      } catch (err) {
        if (stopped) break;
        failures++;
        store.fail(err instanceof Error ? err.message : "Network error");
      }
      const idle = Date.now() - lastInput > IDLE_AFTER_MS ? 3 : 1;
      const gap = background
        ? BACKGROUND_GAP_MS
        : failures
          ? Math.min(20_000, 2500 * failures)
          : // Idle is slower, but a full turn of the cells stays under 24 s: an aircraft is dropped after 50 s
            // without a report, and a position can already be 20 s old when it arrives.
            Math.min(Math.max(2000, 6000 / cells.length) * idle, Math.max(6000, 24_000 / cells.length));
      await pause(Math.max(0, gap - (Date.now() - started)));
    }
  })();

  return () => {
    stopped = true;
    for (const name of inputEvents) window.removeEventListener(name, onInput);
  };
}

const MIL_GAP_MS = 10_000;
const MIL_IDLE_GAP_MS = 20_000;

/**
 * Ask for the military list while `wanted()` says the viewer has military aircraft switched
 * on. One request every ten seconds, twenty when nobody has touched the page for a while,
 * none from a hidden tab. A failure is silent: the cells still report, and the next turn asks again.
 */
export function startMilitary(wanted: () => boolean): () => void {
  let stopped = false;
  let lastInput = Date.now();
  const onInput = () => {
    lastInput = Date.now();
  };
  const inputEvents = ["pointerdown", "pointermove", "keydown", "wheel", "touchstart"] as const;
  for (const name of inputEvents) window.addEventListener(name, onInput, { passive: true });

  (async () => {
    while (!stopped) {
      const started = Date.now();
      if (!document.hidden && wanted()) {
        try {
          const res = await fetch("/api/mil");
          if (res.ok) {
            const payload = (await res.json()) as CellPayload;
            if (stopped) break;
            store.ingest(payload, false, true);
          }
        } catch {
          /* the next turn asks again */
        }
      }
      const gap = Date.now() - lastInput > IDLE_AFTER_MS ? MIL_IDLE_GAP_MS : MIL_GAP_MS;
      await pause(Math.max(0, gap - (Date.now() - started)));
    }
  })();

  return () => {
    stopped = true;
    for (const name of inputEvents) window.removeEventListener(name, onInput);
  };
}
