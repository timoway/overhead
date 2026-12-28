import assert from "node:assert/strict";
import { test } from "node:test";
import { fromCuba, roleOf, roleRank, zoneOf } from "../lib/military.ts";

test("a type designator names the job, and an unknown one names nothing", () => {
  assert.equal(roleOf({ type: "K35R" }), "Tanker");
  assert.equal(roleOf({ type: "k35r" }), "Tanker");
  assert.equal(roleOf({ type: "B762" }), "Tanker");
  assert.equal(roleOf({ type: "P8" }), "Patrol");
  assert.equal(roleOf({ type: "R135" }), "Patrol");
  assert.equal(roleOf({ type: "C17" }), "Transport");
  assert.equal(roleOf({ type: "ZZZZ" }), undefined);
  assert.equal(roleOf({}), undefined);
  assert.ok(roleRank("Tanker") < roleRank("Transport"));
  assert.ok(roleRank("Trainer") < roleRank(undefined));
});

test("places around Cuba get the name of their water", () => {
  assert.equal(zoneOf(24.0, -82.0), "Florida Straits"); // between Key West and Havana
  assert.equal(zoneOf(24.56, -81.76), "Florida Straits"); // Key West
  assert.equal(zoneOf(25.79, -80.29), "Florida"); // Miami
  assert.equal(zoneOf(27.85, -82.52), "Florida"); // MacDill
  assert.equal(zoneOf(27.73, -80.94), "Florida");
  assert.equal(zoneOf(26.69, -79.11), "Bahamas");
  assert.equal(zoneOf(27.5, -84.5), "Gulf of Mexico");
  assert.equal(zoneOf(21.5, -86.0), "Yucatán Channel");
  assert.equal(zoneOf(25.5, -88.0), "Gulf of Mexico");
  assert.equal(zoneOf(19.3, -81.3), "South of Cuba"); // Grand Cayman
  assert.equal(zoneOf(18.0, -76.8), "South of Cuba"); // Kingston
  assert.equal(zoneOf(19.9, -73.6), "Windward Passage");
  assert.equal(zoneOf(19.6, -74.2), "Windward Passage");
  assert.equal(zoneOf(15.0, -72.0), "Caribbean");
  assert.equal(zoneOf(24.0, -77.5), "Bahamas"); // Andros
  assert.equal(zoneOf(23.0, -82.4), "Cuba"); // Havana
  assert.equal(zoneOf(19.9, -75.15), "Cuba"); // Guantanamo Bay
});

test("distance from the island's axis grows to the north, and knows the side", () => {
  const keyWest = fromCuba(24.56, -81.76);
  const cayman = fromCuba(19.3, -81.3);
  assert.ok(keyWest.north && keyWest.nm > 80 && keyWest.nm < 110);
  assert.ok(!cayman.north && cayman.nm > 150 && cayman.nm < 230);
});
