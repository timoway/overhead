import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * The right to follow one aircraft outside the map's own cells.
 *
 * The app looks up a single aircraft by address when it leaves the Southeast, so a flight
 * can be followed across the country. Without a check, that route would look up any aircraft
 * in the world for anyone. So the server hands out a signed token for an aircraft only while
 * it can see that aircraft in one of its cells, and the lookup route asks for the token.
 *
 * A token is `expiry.signature`. It names no viewer and is safe in a link: it says only
 * "this aircraft was over the Southeast in the last half day". It works on any server
 * instance, which a memory of "seen before" would not.
 *
 * FOLLOW_SECRET is the one secret this app has, and it is self-made: any long random string.
 * Without it a deployment follows nothing outside its cells, and says so in the log.
 */

const LIFE_MS = 12 * 3600_000;
const HOUR_MS = 3600_000;

const g = globalThis as typeof globalThis & { __overheadFollowSecret?: string };
// On a developer's machine there is one process, so a secret made at start-up is enough.
const SECRET = process.env.FOLLOW_SECRET || (process.env.VERCEL ? "" : (g.__overheadFollowSecret ??= randomBytes(32).toString("hex")));
if (!SECRET) console.warn("[follow] FOLLOW_SECRET is not set: aircraft cannot be followed outside the cells");

const sign = (hex: string, expiry: string) => createHmac("sha256", SECRET).update(`${hex}.${expiry}`).digest("base64url").slice(0, 32);

/** A token for an aircraft the caller has just seen in a cell. The expiry is on the hour, so the token is the same for an hour. */
export function followToken(hex: string): string | undefined {
  if (!SECRET) return undefined;
  const expiry = (Math.ceil((Date.now() + LIFE_MS) / HOUR_MS) * HOUR_MS).toString(36);
  return `${expiry}.${sign(hex, expiry)}`;
}

export function mayFollow(hex: string, token: string | null): boolean {
  if (!SECRET || !token) return false;
  const [expiry = "", signature = ""] = token.split(".");
  const until = parseInt(expiry, 36);
  if (!/^[0-9a-z]{1,12}$/.test(expiry) || !(until > Date.now()) || until > Date.now() + LIFE_MS + HOUR_MS) return false;
  const want = Buffer.from(sign(hex, expiry));
  const got = Buffer.from(signature);
  return got.length === want.length && timingSafeEqual(got, want);
}
