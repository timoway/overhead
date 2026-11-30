import { AIRLINE_CALLSIGN } from "@/lib/classify";
import { Busy as FeedBusy, findCell, getAircraft, getCell } from "@/lib/server/feed";
import { mayFollow } from "@/lib/server/follow";
import { Busy, lookupRoutes } from "@/lib/server/routes";
import type { RoutePayload } from "@/lib/types";

export const dynamic = "force-dynamic";

const refuse = (status: number, error: string) =>
  Response.json({ error }, { status, headers: { "cache-control": "no-store" } });

/**
 * The scheduled routes for a callsign, but only one that is on the air right now: in the cell
 * the caller names, or as the aircraft the caller holds a follow token for. The check costs
 * little (both answers are already cached for the map) and it means a visitor cannot make this
 * server look up arbitrary strings elsewhere.
 */
export async function GET(req: Request, ctx: { params: Promise<{ callsign: string }> }) {
  const callsign = (await ctx.params).callsign.toUpperCase();
  const query = new URL(req.url).searchParams;
  const keys = [...query.keys()].sort().join();
  const cell = keys === "cell" ? findCell(query.get("cell") ?? "") : undefined;
  const hex = keys === "hex,t" ? (query.get("hex") ?? "") : "";
  const followed = /^[0-9a-f]{6}$/.test(hex) && mayFollow(hex, query.get("t"));
  if (!AIRLINE_CALLSIGN.test(callsign) || (!cell && !followed)) return refuse(400, "Bad request");

  try {
    const { ac } = cell ? await getCell(cell) : await getAircraft(hex);
    if (!ac.some((a) => a.fl?.toUpperCase() === callsign)) return refuse(404, "No aircraft with that callsign is in range");
    const body: RoutePayload = { routes: await lookupRoutes(callsign) };
    return Response.json(body, {
      headers: {
        "cache-control": body.routes.length
          ? "public, max-age=600, s-maxage=21600, stale-while-revalidate=86400"
          : "public, max-age=300, s-maxage=3600",
      },
    });
  } catch (err) {
    const busy = err instanceof Busy || err instanceof FeedBusy;
    const res = refuse(busy ? 503 : 502, err instanceof Error ? err.message : "Route lookup failed");
    if (busy) res.headers.set("retry-after", "5");
    return res;
  }
}
