import { findCell, getCell } from "@/lib/server/feed";

export const dynamic = "force-dynamic";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const cell = findCell(id);
  if (!cell) return Response.json({ error: "Unknown cell" }, { status: 404 });
  // A query string would be a fresh CDN cache key for the same answer.
  if (new URL(req.url).search) return Response.json({ error: "Bad request" }, { status: 400 });

  try {
    const payload = await getCell(cell);
    return Response.json(payload, {
      headers: {
        // Let a CDN absorb concurrent viewers: one upstream call serves everyone for a few seconds.
        "cache-control": "public, max-age=0, s-maxage=5, stale-while-revalidate=10",
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Feed unavailable";
    return Response.json({ error: message }, { status: 502, headers: { "cache-control": "no-store" } });
  }
}
