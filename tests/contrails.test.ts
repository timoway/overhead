import assert from "node:assert/strict";
import { test } from "node:test";
import { bandOf, outlook, persistentContrail } from "../lib/contrails.ts";

/* Reference cases: Florida upper air on 2026-11-28, and formation thresholds computed independently from Schumann 1996. */

test("warm cruise levels make no contrail, however humid", () => {
  assert.equal(persistentContrail(-33.5, 100, 300), false);
  assert.equal(persistentContrail(-43, 100, 250), false);
});

test("the formation threshold at 250 hPa and ice saturation sits near -48.2 °C", () => {
  assert.equal(persistentContrail(-48, 100, 250), false);
  assert.equal(persistentContrail(-49, 100, 250), true);
});

test("cold and humid air at 200 hPa makes a contrail that lasts", () => {
  assert.equal(persistentContrail(-54.5, 100, 200), true);
  assert.equal(persistentContrail(-54.5, 98, 200), true);
});

test("cold but dry air makes a contrail that is gone in a minute", () => {
  assert.equal(persistentContrail(-54.5, 96, 200), false);
  assert.equal(persistentContrail(-60, 40, 200), false);
});

test("chances read like a rain forecast", () => {
  assert.deepEqual([0, 0.19, 0.2, 0.59, 0.6, 1].map(bandOf), ["unlikely", "unlikely", "possible", "possible", "likely", "likely"]);
});

test("an outlook names the hours that reach its band, and the levels that do", () => {
  const hour = 3600_000;
  const hours = [0, 0.1, 0.3, 0.7, 0.8, 0.65, 0.3, 0].map((any, i) => ({ t: i * hour, p: [0, 0.1, any], any }));
  assert.deepEqual(outlook(hours), { band: "likely", from: 3 * hour, to: 5 * hour, levels: [2] });
  // A possible day runs from the first hour that reaches "possible" to the last, dips included.
  const patchy = [0.3, 0.1, 0.4, 0].map((any, i) => ({ t: i * hour, p: [any, 0, 0], any }));
  assert.deepEqual(outlook(patchy), { band: "possible", from: 0, to: 2 * hour, levels: [0] });
});

test("an hour counts the members that flag any level, not the best single level", () => {
  // Three levels at 0.19 each can add up to a real chance.
  assert.equal(outlook([{ t: 0, p: [0.19, 0.19, 0.19], any: 0.45 }])?.band, "possible");
  assert.equal(outlook([{ t: 0, p: [0, 0, 0.05], any: 0.05 }])?.band, "unlikely");
  assert.equal(outlook([]), null);
});
