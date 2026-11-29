import { USER_AGENT, cached } from "@/lib/server/cached";

/**
 * The International Space Station's orbit, as the two-line element set CelesTrak publishes.
 * The browser turns it into positions and passes; an element set stays good for days,
 * and CelesTrak asks clients not to fetch more than every two hours.
 */

const SOURCE = "https://celestrak.org/NORAD/elements/gp.php?CATNR=25544&FORMAT=TLE";
const FRESH_MS = 6 * 3600_000;
const KEEP_MS = 5 * 24 * 3600_000;

export type IssPayload = { line1: string; line2: string };

export function issElements(): Promise<IssPayload> {
  return cached("iss", FRESH_MS, KEEP_MS, async () => {
    const res = await fetch(SOURCE, { headers: { "user-agent": USER_AGENT }, signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`CelesTrak answered ${res.status}`);
    const lines = (await res.text()).split("\n").map((l) => l.trimEnd());
    const line1 = lines.find((l) => l.startsWith("1 25544"));
    const line2 = lines.find((l) => l.startsWith("2 25544"));
    if (!line1 || !line2 || line1.length !== 69 || line2.length !== 69) throw new Error("CelesTrak sent no element set");
    return { line1, line2 };
  });
}
