import type { NextRequest } from "next/server";

// Token metadata JSON (Metaplex standard). Everything is encoded in the URI set at launch, so it can't drift.
export function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  const image = p.get("i") ?? "";
  return Response.json(
    {
      name: (p.get("n") ?? "").slice(0, 32),
      symbol: (p.get("s") ?? "").slice(0, 10),
      description: "Launched on BATS with a SOL floor from its first trade.",
      image: /^https:\/\//.test(image) ? image : "",
    },
    { headers: { "cache-control": "public, max-age=31536000, immutable" } },
  );
}
