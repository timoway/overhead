import { issElements } from "@/lib/server/iss";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  // A query string would be a fresh CDN cache key for the same answer.
  if (new URL(req.url).search) return Response.json({ error: "Bad request" }, { status: 400 });
  try {
    return Response.json(await issElements(), {
      headers: { "cache-control": "public, max-age=3600, s-maxage=21600, stale-while-revalidate=86400" },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Orbit lookup failed";
    return Response.json({ error: message }, { status: 502, headers: { "cache-control": "no-store" } });
  }
}
