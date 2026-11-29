import { bandOf } from "./altitude.ts";
import { greatCircle } from "./geo.ts";
import type { TrailPoint } from "./types.ts";

/** Two points further apart in time than this have nothing recorded between them. */
const GAP_S = 300;
/** The server keeps one point every ten seconds; a point of its own closer than that to one of ours says nothing new. */
const SAME_S = 10;

type Line = [number, number][];

/** One stretch of a track as the map draws it, as [lon, lat] points. */
export type TrailPiece =
  /** Recorded positions inside one altitude band. */
  | { kind: "trail"; band: number; line: Line }
  /** Nothing was recorded here: the great circle between the last point before and the first point after. */
  | { kind: "gap"; line: Line };

/**
 * A track cut into pieces that join end to end: a new piece where the altitude band changes,
 * and a gap piece across any stretch with no positions. `now` is where the aircraft is this moment.
 */
export function trailPieces(pts: TrailPoint[], now?: [number, number]): TrailPiece[] {
  const out: TrailPiece[] = [];
  let run: Line = [];
  let runBand = -1;
  let prev: TrailPoint | undefined;
  const flush = () => {
    if (run.length > 1) out.push({ kind: "trail", band: runBand, line: run });
  };
  for (const p of pts) {
    const [t, lat, lon, alt] = p;
    const band = bandOf(alt < 0 ? null : alt, alt === -1);
    const joint = run[run.length - 1];
    if (prev && t - prev[0] > GAP_S) {
      flush();
      const line = greatCircle(prev[1], prev[2], lat, lon, 16);
      if (line.length > 1) out.push({ kind: "gap", line });
      run = [];
    } else if (band !== runBand && joint) {
      flush();
      run = [joint];
    }
    runBand = band;
    run.push([lon, lat]);
    prev = p;
  }
  if (now) run.push(now);
  flush();
  return out;
}

/**
 * The browser's recording of a flight and the server's, as one track in time order. Every point
 * of `mine` stays. A point of `theirs` is added where `mine` has none near it: before it starts,
 * after it ends, and inside a hole left while this tab was not polling. Both lists are in time order.
 */
export function mergeTrails(mine: TrailPoint[], theirs: TrailPoint[]): TrailPoint[] {
  const out: TrailPoint[] = [];
  let i = 0;
  for (const p of theirs) {
    for (let m = mine[i]; m && m[0] <= p[0]; m = mine[++i]) out.push(m);
    const before = out[out.length - 1];
    const after = mine[i];
    if ((!before || p[0] - before[0] >= SAME_S) && (!after || after[0] - p[0] >= SAME_S)) out.push(p);
  }
  return out.concat(mine.slice(i));
}
