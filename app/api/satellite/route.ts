import { satelliteTime } from "@/lib/server/satellite";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  // A query string would be a fresh CDN cache key for the same answer.
  if (new URL(req.url).search) return Response.json({ error: "Bad request" }, { status: 400 });
  try {
    const body = await satelliteTime();
    return Response.json(body, {
      // "No picture" is not held at the CDN for long.
      headers: { "cache-control": body.takenAt === null ? "public, max-age=0, s-maxage=60" : "public, max-age=120, s-maxage=300, stale-while-revalidate=900" },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Satellite lookup failed";
    return Response.json({ error: message }, { status: 502, headers: { "cache-control": "no-store" } });
  }
}
