import { Busy, getAircraft } from "@/lib/server/feed";
import { mayFollow } from "@/lib/server/follow";

export const dynamic = "force-dynamic";

const refuse = (status: number, error: string) => Response.json({ error }, { status, headers: { "cache-control": "no-store" } });

/**
 * One aircraft by address, for a viewer following it outside the map's cells. It needs the
 * token the server gave out while the aircraft was over the Southeast (see lib/server/follow.ts),
 * so this is not a way to look up any aircraft in the world.
 */
export async function GET(req: Request, ctx: { params: Promise<{ hex: string }> }) {
  const hex = (await ctx.params).hex.toLowerCase();
  const query = new URL(req.url).searchParams;
  // Six hex digits only: a "~" address is not one the feed can be asked for, and it counts bad requests.
  if (!/^[0-9a-f]{6}$/.test(hex) || [...query.keys()].join() !== "t") return refuse(400, "Bad request");
  if (!mayFollow(hex, query.get("t"))) return refuse(403, "This aircraft cannot be followed from here");
  try {
    return Response.json(await getAircraft(hex), { headers: { "cache-control": "public, max-age=0, s-maxage=5" } });
  } catch (err) {
    if (!(err instanceof Busy)) return refuse(502, err instanceof Error ? err.message : "Lookup failed");
    const res = refuse(503, err.message);
    res.headers.set("retry-after", "10");
    return res;
  }
}
