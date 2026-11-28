import { getTrail } from "@/lib/server/feed";
import type { TrailPayload } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, ctx: { params: Promise<{ hex: string }> }) {
  const { hex } = await ctx.params;
  if (!/^~?[0-9a-fA-F]{6}$/.test(hex)) return Response.json({ error: "Bad hex" }, { status: 400 });
  const body: TrailPayload = { pts: getTrail(hex) };
  return Response.json(body, { headers: { "cache-control": "no-store" } });
}
