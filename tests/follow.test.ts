import assert from "node:assert/strict";
import { test } from "node:test";
import { followToken, mayFollow } from "../lib/server/follow.ts";

test("a follow token lets its own aircraft through, and no other", () => {
  const token = followToken("a1b2c3");
  assert.ok(token);
  assert.equal(mayFollow("a1b2c3", token), true);
  assert.equal(mayFollow("a1b2c4", token), false);
});

test("a token is refused when it is missing, altered, expired or dated too far ahead", () => {
  const token = followToken("a1b2c3") as string;
  const [expiry, signature] = token.split(".") as [string, string];
  assert.equal(mayFollow("a1b2c3", null), false);
  assert.equal(mayFollow("a1b2c3", ""), false);
  assert.equal(mayFollow("a1b2c3", `${expiry}.${signature.slice(0, -1)}x`), false);
  assert.equal(mayFollow("a1b2c3", expiry), false);
  // A signature is tied to its expiry: moving the date breaks it, in either direction.
  const earlier = (Date.now() - 1000).toString(36);
  const later = (Date.now() + 365 * 86400_000).toString(36);
  assert.equal(mayFollow("a1b2c3", `${earlier}.${signature}`), false);
  assert.equal(mayFollow("a1b2c3", `${later}.${signature}`), false);
});

test("the token is the same for the rest of the hour, so links and caches agree", () => {
  assert.equal(followToken("a1b2c3"), followToken("a1b2c3"));
});
