import assert from "node:assert/strict";
import { test } from "node:test";
import { missionOf } from "../lib/mission.ts";

test("a helicopter in daylight is treating water for larvae", () => {
  assert.equal(missionOf(true, 35), "larvicide");
  assert.equal(missionOf(true, 0.5), "larvicide");
});

test("anything flying after sunset is spraying for adult mosquitoes", () => {
  assert.equal(missionOf(true, -4), "adulticide");
  assert.equal(missionOf(false, -20), "adulticide");
});

test("a fixed-wing aircraft in daylight could be doing anything, and the app says so", () => {
  assert.equal(missionOf(false, 35), "unclear");
});
