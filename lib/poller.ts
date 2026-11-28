import { CELLS, CELL_RADIUS_NM, HOME, type Cell } from "@/lib/config";
import { distanceNm } from "@/lib/geo";
import { store } from "@/lib/store";
import type { CellPayload } from "@/lib/types";

export type Box = { west: number; south: number; east: number; north: number };

const HOME_CELL = CELLS[0] as Cell;

/** Cells whose circle touches the visible map, plus the home cell so "nearest to home" always works. */
export function cellsFor(box: Box | null): Cell[] {
  if (!box) return [HOME_CELL];
  const visible = CELLS.filter((c) => {
    const lat = Math.min(box.north, Math.max(box.south, c.lat));
    const lon = Math.min(box.east, Math.max(box.west, c.lon));
    return distanceNm(c.lat, c.lon, lat, lon) <= CELL_RADIUS_NM;
  });
  if (!visible.some((c) => c.id === HOME_CELL.id)) visible.unshift(HOME_CELL);
  // Start each cycle nearest the middle of the screen.
  const midLat = (box.north + box.south) / 2;
  const midLon = (box.east + box.west) / 2;
  return visible.sort(
    (a, b) => distanceNm(a.lat, a.lon, midLat, midLon) - distanceNm(b.lat, b.lon, midLat, midLon),
  );
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Poll the visible cells in rotation until `stop()` is called.
 * One cell on screen refreshes every 5 s; six on screen refresh every 8 s each.
 * The server enforces the real upstream limit; this just avoids asking for nothing.
 */
export function startPolling(getBox: () => Box | null): () => void {
  let stopped = false;
  let turn = 0;
  let failures = 0;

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
      await waitVisible();
      if (stopped) break;
      const cells = cellsFor(getBox());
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
        store.ingest(payload);
        failures = 0;
      } catch (err) {
        if (stopped) break;
        failures++;
        store.fail(err instanceof Error ? err.message : "Network error");
      }
      const gap = failures ? Math.min(20_000, 2500 * failures) : Math.max(1300, 5000 / cells.length);
      await sleep(Math.max(0, gap - (Date.now() - started)));
    }
  })();

  return () => {
    stopped = true;
  };
}

export const HOME_POINT = HOME;
