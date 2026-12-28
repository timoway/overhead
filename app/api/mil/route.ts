import { getMilitary } from "@/lib/server/feed";

export const dynamic = "force-dynamic";

/**
 * Military aircraft over the Gulf, the Caribbean and the western Atlantic, including the
 * water no cell reaches. One upstream request serves every viewer for ten seconds.
 */
export async function GET(req: Request) {
  // A query string would be a fresh CDN cache key for the same answer.
  if (new URL(req.url).search) return Response.json({ error: "Bad request" }, { status: 400 });
  try {
    return Response.json(await getMilitary(), {
      headers: { "cache-control": "public, max-age=0, s-maxage=8, stale-while-revalidate=10" },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Feed unavailable";
    return Response.json({ error: message }, { status: 502, headers: { "cache-control": "no-store" } });
  }
}
