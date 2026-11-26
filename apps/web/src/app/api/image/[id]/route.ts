import { kv } from "@/lib/kv";

export async function GET(_req: Request, ctx: RouteContext<"/api/image/[id]">) {
  const { id } = await ctx.params;
  if (!/^[0-9a-f]{32}$/.test(id)) return new Response("not found", { status: 404 });
  const store = kv();
  const hit = store ? await store.getWithMetadata<{ type: string }>(`img:${id}`, "arrayBuffer") : null;
  if (!hit?.value) return new Response("not found", { status: 404 });
  return new Response(hit.value, {
    headers: {
      "content-type": hit.metadata?.type ?? "application/octet-stream",
      "cache-control": "public, max-age=31536000, immutable",
      "x-content-type-options": "nosniff",
    },
  });
}
