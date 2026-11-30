import { findCell, getCell, getTrail } from "@/lib/server/feed";
import { followToken } from "@/lib/server/follow";
import { flightHistory } from "@/lib/server/history";
import { mergeTrails } from "@/lib/trail";
import type { TrailPayload } from "@/lib/types";

export const dynamic = "force-dynamic";

/**
 * The track of one aircraft: what this server recorded, and the earlier part of the flight
 * from OpenSky. The earlier part is only asked for when the aircraft is on the air right now
 * in the cell the caller names, so a visitor cannot make this server look up arbitrary
 * aircraft elsewhere.
 */
export async function GET(req: Request, ctx: { params: Promise<{ hex: string }> }) {
  const hex = (await ctx.params).hex.toLowerCase();
  const query = new URL(req.url).searchParams;
  const cell = findCell(query.get("cell") ?? "");
  if (!/^~?[0-9a-f]{6}$/.test(hex) || [...query.keys()].some((k) => k !== "cell")) {
    return Response.json({ error: "Bad request" }, { status: 400, headers: { "cache-control": "no-store" } });
  }
  let pts = getTrail(hex);
  let history = false;
  let follow: string | undefined;
  // A "~" address is not a real aircraft address; OpenSky cannot know it.
  if (cell && !hex.startsWith("~")) {
    const inRange = await getCell(cell).then(({ ac }) => ac.some((a) => a.hex === hex), () => false);
    // Seen in a cell just now: the viewer may go on following it when it leaves.
    if (inRange) follow = followToken(hex);
    const earlier = inRange ? await flightHistory(hex) : [];
    history = earlier.length > 0;
    if (history) pts = mergeTrails(pts, earlier);
  }
  const body: TrailPayload = { pts, history, follow };
  // With history, shared for two minutes: the browser records the newest part itself, and OpenSky is asked less.
  return Response.json(body, { headers: { "cache-control": history ? "public, max-age=0, s-maxage=120" : "no-store" } });
}
