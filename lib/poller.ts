import { CELLS, CELL_RADIUS_NM, HOME, WATCH, type Cell } from "@/lib/config";
import { distanceNm } from "@/lib/geo";
import { store } from "@/lib/store";
import type { CellPayload } from "@/lib/types";

export type Box = { west: number; south: number; east: number; north: number };

const HOME_CELL = CELLS[0] as Cell;

export type Point = { lat: number; lon: number };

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
  if (focus) {
    let best: Cell | null = null;
    let bestNm = CELL_RADIUS_NM;
    for (const c of CELLS) {
      const nm = distanceNm(c.lat, c.lon, focus.lat, focus.lon);
      if (nm <= bestNm) {
        best = c;
        bestNm = nm;
      }
    }
    if (best) wanted.add(best.id);
  }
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
const WATCH_CELL = CELLS.reduce(
  (best, c) =>
    distanceNm(c.lat, c.lon, WATCH.area.lat, WATCH.area.lon) < distanceNm(best.lat, best.lon, WATCH.area.lat, WATCH.area.lon)
      ? c
      : best,
  HOME_CELL,
);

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
          : Math.max(2000, 6000 / cells.length) * idle;
      await pause(Math.max(0, gap - (Date.now() - started)));
    }
  })();

  return () => {
    stopped = true;
    for (const name of inputEvents) window.removeEventListener(name, onInput);
  };
}

export const HOME_POINT = HOME;
