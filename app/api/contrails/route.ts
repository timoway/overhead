import { contrailForecast } from "@/lib/server/contrails";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  // A query string would be a fresh CDN cache key for the same answer.
  if (new URL(req.url).search) return Response.json({ error: "Bad request" }, { status: 400 });
  try {
    return Response.json(await contrailForecast(), {
      // The forecast changes four times a day; let the CDN answer almost every request.
      headers: { "cache-control": "public, max-age=600, s-maxage=3600, stale-while-revalidate=10800" },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Forecast lookup failed";
    return Response.json({ error: message }, { status: 502, headers: { "cache-control": "no-store" } });
  }
}
