import { kv, type TokenMetadata } from "@/lib/kv";

// Token metadata JSON (Metaplex standard), stored at launch under meta:<mint>.
export async function GET(_req: Request, ctx: RouteContext<"/api/metadata/[mint]">) {
  const { mint } = await ctx.params;
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(mint)) return Response.json({ error: "bad mint" }, { status: 400 });
  const m = (await kv()?.get(`meta:${mint}`, "json")) as TokenMetadata | null;
  if (!m) return Response.json({ error: "unknown token" }, { status: 404 });
  return Response.json(m, { headers: { "cache-control": "public, max-age=300" } });
}
