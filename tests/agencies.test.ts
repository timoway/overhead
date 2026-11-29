import assert from "node:assert/strict";
import { test } from "node:test";
import { AGENCY_NAMES, agencyOf } from "../lib/agencies.ts";
import { WATCH_FLEET } from "../lib/watchFleet.ts";

/* lib/watch.ts cannot be loaded here (it uses the app's import alias), so its hand-added names are repeated. */
const HAND_ADDED = ["Sarasota County Mosquito Management", "Hillsborough County Mosquito Management"];

test("every agency with spray details is an agency the watch list can name", () => {
  const known = new Set([...Object.values(WATCH_FLEET), ...HAND_ADDED]);
  for (const name of AGENCY_NAMES) assert.ok(known.has(name), `${name} is not a watch-list owner`);
});

test("every agency says where it posts its treatments, over https", () => {
  for (const name of AGENCY_NAMES) assert.match(agencyOf(name)?.notice?.href ?? "", /^https:\/\//);
});

test("an owner without details gets none, and no inherited property passes for one", () => {
  assert.equal(agencyOf("Somewhere Else Mosquito Control"), undefined);
  assert.equal(agencyOf("constructor"), undefined);
});
