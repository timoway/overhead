import assert from "node:assert/strict";
import { test } from "node:test";
import { fromWaypoints, mergeTrails, trailPieces, type TrailPiece } from "../lib/trail.ts";
import type { TrailPoint } from "../lib/types.ts";

/** A point `s` seconds in, `s / 100` degrees east along the 27th parallel, at `alt` feet. */
const at = (s: number, alt = 30000): TrailPoint => [s, 27, -86 + s / 100, alt];
const every = (from: number, to: number, step: number, alt = 30000) => {
  const out: TrailPoint[] = [];
  for (let s = from; s <= to; s += step) out.push(at(s, alt));
  return out;
};

/** Each piece must start where the one before it ended, so the drawn path has no hole. */
function assertUnbroken(pieces: TrailPiece[]) {
  for (let i = 1; i < pieces.length; i++) {
    const end = pieces[i - 1]?.line.at(-1) ?? [];
    const start = pieces[i]?.line[0] ?? [];
    assert.ok(Math.abs((end[0] ?? 0) - (start[0] ?? 1)) < 1e-9 && Math.abs((end[1] ?? 0) - (start[1] ?? 1)) < 1e-9, `piece ${i} starts where piece ${i - 1} ended`);
  }
}

test("a track with no pause is one piece per altitude band, joined end to end", () => {
  const pieces = trailPieces([...every(0, 60, 10, 30000), ...every(70, 120, 10, 3000)]);
  assert.deepEqual(pieces.map((p) => p.kind), ["trail", "trail"]);
  assert.equal(pieces.reduce((n, p) => n + p.line.length, 0), 13 + 1);
  assertUnbroken(pieces);
});

test("a stretch with no positions is bridged by a gap piece, not left blank", () => {
  // Cruise far out, twelve minutes of nothing, then the descent close in.
  const pieces = trailPieces([...every(0, 60, 10, 33850), ...every(780, 840, 10, 6000)]);
  assert.deepEqual(pieces.map((p) => p.kind), ["trail", "gap", "trail"]);
  assertUnbroken(pieces);
  const gap = pieces[1]?.line ?? [];
  assert.ok(Math.abs((gap[0]?.[0] ?? 0) - (-86 + 0.6)) < 1e-9);
  assert.ok(Math.abs((gap.at(-1)?.[0] ?? 0) - (-86 + 7.8)) < 1e-9);
  // A great circle between two points on one parallel bows toward the pole.
  assert.ok((gap[8]?.[1] ?? 0) > 27);
});

test("a pause shorter than five minutes is still one recorded line", () => {
  assert.deepEqual(trailPieces([at(0), at(10), at(300), at(310)]).map((p) => p.kind), ["trail"]);
});

test("a single position between two pauses is kept on the path", () => {
  const pieces = trailPieces([at(0), at(10), at(1000), at(2000), at(2010)]);
  assert.deepEqual(pieces.map((p) => p.kind), ["trail", "gap", "gap", "trail"]);
  assertUnbroken(pieces);
});

test("the line runs on to where the aircraft is now", () => {
  const now: [number, number] = [-85.7, 27.01];
  assert.deepEqual(trailPieces([at(0), at(10)], now).at(-1)?.line.at(-1), now);
  // One recorded point and the aircraft itself already make a line.
  assert.equal(trailPieces([at(0)], now).length, 1);
  assert.deepEqual(trailPieces([at(0)]), []);
});

test("a pause in which the aircraft did not move draws nothing extra", () => {
  const parked: TrailPoint[] = [[0, 27, -82, -1], [900, 27, -82, -1], [910, 27.001, -82, -1]];
  assert.deepEqual(trailPieces(parked).map((p) => p.kind), ["trail"]);
});

test("server history goes in front of what the browser saw", () => {
  const mine = every(100, 160, 6);
  const merged = mergeTrails(mine, every(0, 150, 10));
  assert.deepEqual(merged.map((p) => p[0]), [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, ...mine.map((p) => p[0])]);
});

test("server history fills a hole in what the browser saw", () => {
  // The tab was hidden from 60 to 780 while another device kept the server's record going.
  const mine = [...every(0, 60, 6), ...every(780, 840, 6)];
  const merged = mergeTrails(mine, every(0, 840, 10));
  const times = merged.map((p) => p[0]);
  assert.deepEqual(times, [...times].sort((a, b) => a - b));
  for (const p of mine) assert.ok(merged.includes(p));
  assert.deepEqual(trailPieces(merged).map((p) => p.kind), ["trail"]);
  // Nothing was added where the browser already had the flight.
  assert.equal(merged.filter((p) => p[0] <= 60).length, 11);
});

test("merging the same record twice, or an empty one, changes nothing", () => {
  const mine = every(0, 120, 10);
  assert.deepEqual(mergeTrails(mine, mine), mine);
  assert.deepEqual(mergeTrails(mine, []), mine);
  assert.deepEqual(mergeTrails([], mine), mine);
});

test("waypoints up to fifteen minutes apart become one recorded line", () => {
  // Take-off, a turn, then a long straight cruise leg and the start of the descent.
  const filled = fromWaypoints([at(0, 1000), at(20, 2000), at(900, 36000), at(1790, 36000), at(1800, 35000)]);
  assert.deepEqual(trailPieces(filled).map((p) => p.kind).includes("gap"), false);
  // The waypoints themselves are all still there, in order.
  for (const s of [0, 20, 900, 1790, 1800]) assert.ok(filled.some((p) => p[0] === s));
  assert.deepEqual(filled.map((p) => p[0]), [...filled.map((p) => p[0])].sort((a, b) => a - b));
  // Halfway up the climb leg the level is halfway too.
  const mid = filled.find((p) => p[0] === 460);
  assert.equal(mid?.[3], 19000);
});

test("a step longer than the waypoint rule stays a hole", () => {
  const filled = fromWaypoints([at(0), at(10), at(2000), at(2010)]);
  assert.equal(filled.length, 4);
  assert.deepEqual(trailPieces(filled).map((p) => p.kind), ["trail", "gap", "trail"]);
});

test("a level no aircraft could reach is dropped as a bad reading", () => {
  // SCX213 on Sunday 2026-11-29: the first waypoint, on the runway, read 65,997 ft.
  const filled = fromWaypoints([at(0, 65997), at(33, 997), at(45, 997), at(59, 1998)]);
  assert.deepEqual(filled.map((p) => p[3]), [997, 997, 1998]);
  // A spike in the middle goes too; a steep but real descent stays.
  assert.deepEqual(fromWaypoints([at(0, 30000), at(20, 30000), at(40, 3000), at(60, 30000), at(80, 30000)]).map((p) => p[0]), [0, 20, 60, 80]);
  assert.deepEqual(fromWaypoints([at(0, 30000), at(60, 26000), at(120, 22000)]).length, 3);
  assert.deepEqual(fromWaypoints([at(0, 30000)]).length, 1);
});
