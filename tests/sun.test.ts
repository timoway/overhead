import assert from "node:assert/strict";
import { test } from "node:test";
import { inShadow, sunDirection, sunElevation } from "../lib/sun.ts";

const deg = (rad: number) => (rad * 180) / Math.PI;

test("at the March equinox the Sun is on the equator, at the first point of Aries", () => {
  const s = sunDirection(Date.UTC(2026, 2, 20, 14, 46));
  assert.ok(Math.abs(deg(Math.asin(s.z))) < 0.05);
  assert.ok(Math.abs(deg(Math.atan2(s.y, s.x))) < 0.05);
});

test("at the June solstice it stands 23.4° north", () => {
  const s = sunDirection(Date.UTC(2026, 5, 21, 8, 25));
  assert.ok(Math.abs(deg(Math.asin(s.z)) - 23.44) < 0.05);
});

test("the direction is a unit vector", () => {
  const s = sunDirection(Date.UTC(2026, 10, 28, 12));
  assert.ok(Math.abs(Math.hypot(s.x, s.y, s.z) - 1) < 1e-9);
});

test("a satellite is dark only inside the cylinder behind the Earth", () => {
  const sun = { x: 1, y: 0, z: 0 };
  assert.equal(inShadow({ x: 6800, y: 0, z: 0 }, sun), false); // on the day side
  assert.equal(inShadow({ x: -6800, y: 0, z: 0 }, sun), true); // straight behind
  assert.equal(inShadow({ x: -1000, y: 6800, z: 0 }, sun), false); // behind, but clear of the limb
  assert.equal(inShadow({ x: -3000, y: 6000, z: 0 }, sun), true);
});

test("the Sun's height over Venice, Florida matches the almanac", () => {
  const venice = [27.045, -82.4] as const;
  // 28 November 2026: local noon is near 12:17 EST (17:17 UTC), when the Sun stands about 41.6° high.
  assert.ok(Math.abs(sunElevation(Date.UTC(2026, 10, 28, 17, 17), ...venice) - 41.6) < 0.5);
  // Sunset that day is about 5:35 PM EST (22:35 UTC): on the horizon, within the half degree refraction adds.
  assert.ok(Math.abs(sunElevation(Date.UTC(2026, 10, 28, 22, 35), ...venice)) < 1);
  // Two hours later it is night.
  assert.ok(sunElevation(Date.UTC(2026, 10, 29, 0, 35), ...venice) < -20);
});
