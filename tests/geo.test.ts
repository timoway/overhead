import assert from "node:assert/strict";
import { test } from "node:test";
import { bearing, compassPoint, destination, distanceNm } from "../lib/geo.ts";

const SRQ = [27.3954, -82.5544] as const;
const TPA = [27.9755, -82.5332] as const;

test("distance between two airports matches the chart", () => {
  // Sarasota to Tampa is 35 NM.
  assert.ok(Math.abs(distanceNm(...SRQ, ...TPA) - 34.8) < 0.5);
  assert.equal(distanceNm(...SRQ, ...SRQ), 0);
});

test("bearing and compass point agree", () => {
  const north = bearing(...SRQ, ...TPA);
  assert.ok(north < 5 || north > 355);
  assert.equal(compassPoint(north), "N");
  assert.equal(compassPoint(225), "SW");
});

test("flying a bearing and a distance arrives where the distance says", () => {
  const [lon, lat] = destination(...SRQ, 90, 60);
  assert.ok(Math.abs(distanceNm(...SRQ, lat, lon) - 60) < 0.05);
  assert.ok(lon > SRQ[1]);
});
