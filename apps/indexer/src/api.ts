// Read API + Helius webhook, as a plain fetch handler (Cloudflare Worker and Node share it).
//   POST /webhooks/helius        Authorization: <HELIUS_WEBHOOK_SECRET>; any payload -> catch-up pass
//   GET  /health                 cursor + counts
//   GET  /vaults                 every vault, latest state
//   GET  /vaults/:mint           vault + floor history + open loans + recent events
//   GET  /events?mint=&limit=    recent floor-program events
//   GET  /ledger?limit=          keeper ledger (fee routing, payouts, settles)
//   GET  /creators/:wallet       creator share held by the fee router, and their vaults
import * as D from "@bats/db";

export interface ApiDeps {
  db: D.Db;
  webhookSecret: string;
  /** Start a catch-up pass without making Helius wait (Worker: ctx.waitUntil). */
  trigger: () => void;
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body, (_, v) => (typeof v === "bigint" ? v.toString() : v)), {
    status,
    headers: { "content-type": "application/json", "access-control-allow-origin": "*", "cache-control": "no-store" },
  });

/** Constant-time compare of two strings. */
function same(a: string, b: string) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export async function handleApi(req: Request, deps: ApiDeps): Promise<Response> {
  const url = new URL(req.url);
  const p = url.pathname.split("/").filter(Boolean);
  const { db } = deps;
  try {
    if (req.method === "OPTIONS") return new Response(null, { headers: { "access-control-allow-origin": "*", "access-control-allow-methods": "GET" } });
    if (req.method === "POST" && url.pathname === "/webhooks/helius") {
      if (deps.webhookSecret.length < 16 || !same(req.headers.get("authorization") ?? "", deps.webhookSecret)) return json(401, { error: "unauthorized" });
      deps.trigger();
      return json(200, { ok: true });
    }
    if (req.method !== "GET") return json(405, { error: "method not allowed" });
    const limit = Number(url.searchParams.get("limit") ?? 100);
    if (url.pathname === "/health") {
      const n = async (t: string) => (await db.first<{ n: number }>(`SELECT COUNT(*) AS n FROM ${t}`))?.n ?? 0;
      return json(200, { cursor: await D.getCursor(db), vaults: await n("vaults"), events: await n("events"), loans: await n("loans"), ledger: await n("ledger") });
    }
    if (p[0] === "vaults" && p.length === 1) return json(200, await D.listVaults(db));
    if (p[0] === "vaults" && p.length === 2) {
      const v = await D.getVault(db, p[1]);
      if (!v) return json(404, { error: "unknown vault" });
      return json(200, { vault: v, history: await D.floorHistory(db, p[1]), loans: await D.openLoans(db, p[1]), events: await D.recentEvents(db, { mint: p[1], limit: 50 }) });
    }
    if (url.pathname === "/events") return json(200, await D.recentEvents(db, { mint: url.searchParams.get("mint") ?? undefined, limit }));
    if (url.pathname === "/ledger") return json(200, await D.ledgerRows(db, limit));
    if (p[0] === "creators" && p.length === 2) {
      const vaults = ((await D.listVaults(db)) as { creator: string | null }[]).filter((v) => v.creator === p[1]);
      return json(200, { creator: p[1], owedLamports: (await D.creatorBalance(db, p[1])).toString(), vaults });
    }
    return json(404, { error: "not found" });
  } catch (e) {
    return json(500, { error: (e as Error).message });
  }
}
