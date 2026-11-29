import assert from "node:assert/strict";
import { test } from "node:test";
import { QUIET_MS, blank, sight, type Sighting } from "../lib/flights.ts";

const MIN = 60_000;
const ground: Sighting = { onGround: true, inArea: true, altFt: null, climbFpm: 0 };
const low: Sighting = { onGround: false, inArea: true, altFt: 300, climbFpm: 500 };
const cruise: Sighting = { onGround: false, inArea: true, altFt: 1200, climbFpm: 0 };

test("seen on the ground, then in the air: it took off", () => {
  const m = blank();
  assert.equal(sight(m, ground, 0), null);
  assert.equal(sight(m, low, 1 * MIN), "takeoff");
});

test("one flight raises one alert, however often it is seen", () => {
  const m = blank();
  assert.equal(sight(m, cruise, 0), "airborne");
  for (let t = 1; t <= 90; t++) assert.equal(sight(m, cruise, t * MIN), null);
});

test("a drop-out shorter than the quiet period is the same flight", () => {
  const m = blank();
  sight(m, cruise, 0);
  assert.equal(sight(m, low, QUIET_MS - MIN), null);
});

test("after a long silence it is a new flight, but not a take-off we did not see", () => {
  const m = blank();
  sight(m, cruise, 0);
  // Reappears low and climbing, as a spraying helicopter does all day.
  assert.equal(sight(m, low, QUIET_MS + MIN), "airborne");
});

test("a landing ends the flight, so a second sortie soon after alerts again", () => {
  const m = blank();
  assert.equal(sight(m, cruise, 0), "airborne");
  for (let t = 5; t <= 8; t++) sight(m, ground, t * MIN);
  assert.equal(sight(m, low, 10 * MIN), "takeoff");
});

test("one stray ground report in the hover does not end the flight", () => {
  const m = blank();
  sight(m, cruise, 0);
  sight(m, ground, 1 * MIN);
  assert.equal(sight(m, cruise, 1.2 * MIN), null);
});

test("first sight low and climbing is a take-off; first sight at height is not", () => {
  assert.equal(sight(blank(), low, 0), "takeoff");
  assert.equal(sight(blank(), cruise, 0), "airborne");
});

test("an aircraft outside the area raises nothing until it comes in", () => {
  const m = blank();
  assert.equal(sight(m, { ...cruise, inArea: false }, 0), null);
  assert.equal(sight(m, cruise, 5 * MIN), "airborne");
});
