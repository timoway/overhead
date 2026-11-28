import { CALLSIGN_RE, lookupRoute } from "@/lib/server/routes";
import type { RoutePayload } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, ctx: { params: Promise<{ callsign: string }> }) {
  const { callsign: rawCallsign } = await ctx.params;
  const callsign = rawCallsign.toUpperCase();
  if (!CALLSIGN_RE.test(callsign)) return Response.json({ error: "Bad callsign" }, { status: 400 });

  try {
    const route = await lookupRoute(callsign);
    const body: RoutePayload = { route };
    return Response.json(body, {
      headers: {
        "cache-control": route
          ? "public, max-age=600, s-maxage=21600, stale-while-revalidate=86400"
          : "public, max-age=300, s-maxage=3600",
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Route lookup failed";
    return Response.json({ error: message }, { status: 502, headers: { "cache-control": "no-store" } });
  }
}
