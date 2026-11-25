// Indexer service: catch-up loop + Helius webhook nudge + read API for the web app and bots.
//   RPC_URL=... DB_PATH=./bats.db HELIUS_WEBHOOK_SECRET=... PORT=8788 node apps/indexer/src/server.ts
// Routes:
//   POST /webhooks/helius        Authorization: <HELIUS_WEBHOOK_SECRET>; any payload -> run a catch-up pass
//   GET  /health                 cursor + counts
//   GET  /vaults                 every vault, latest state
//   GET  /vaults/:mint           vault + floor history + open loans + recent events
//   GET  /events?mint=&limit=    recent floor-program events
//   GET  /ledger?limit=          keeper ledger (fee routing, payouts, settles)
//   GET  /creators/:wallet       creator share held by the fee router, and their vaults
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { timingSafeEqual } from "node:crypto";
import { Connection } from "@solana/web3.js";
import * as D from "@bats/db";
import { catchUp } from "./indexer.ts";

function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing required env var: ${name}`);
  return v;
}

const conn = new Connection(requireEnv("RPC_URL"), "confirmed");
const db = D.openDb(requireEnv("DB_PATH"));
const SECRET = requireEnv("HELIUS_WEBHOOK_SECRET");
const PORT = Number(requireEnv("PORT"));
const POLL_MS = 60_000; // safety net when no webhook arrives

const json = (res: ServerResponse, status: number, body: unknown) => {
  res.writeHead(status, { "content-type": "application/json", "access-control-allow-origin": "*" });
  res.end(JSON.stringify(body, (_, v) => (typeof v === "bigint" ? v.toString() : v)));
};
const sameSecret = (got: string) => {
  const a = Buffer.from(got), b = Buffer.from(SECRET);
  return a.length === b.length && timingSafeEqual(a, b);
};
async function drain(req: IncomingMessage, max = 1_000_000) {
  let size = 0;
  for await (const chunk of req) { size += (chunk as Buffer).length; if (size > max) throw new Error("body too large"); }
}

async function run(reason: string) {
  try {
    const r = await catchUp(conn, db);
    if (r.transactions) console.log(`${new Date().toISOString()} ${reason}: ${r.transactions} txs, ${r.events} events, ${r.vaults} vaults`);
  } catch (e) {
    console.error(`${reason} failed:`, (e as Error).message);
  }
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://x");
  const p = url.pathname.split("/").filter(Boolean);
  try {
    if (req.method === "POST" && url.pathname === "/webhooks/helius") {
      if (!sameSecret(req.headers.authorization ?? "")) return json(res, 401, { error: "unauthorized" });
      await drain(req);
      void run("webhook"); // answer fast; Helius retries slow endpoints
      return json(res, 200, { ok: true });
    }
    if (req.method !== "GET") return json(res, 405, { error: "method not allowed" });
    const limit = Number(url.searchParams.get("limit") ?? 100);
    if (url.pathname === "/health") {
      const c = (q: string) => (db.prepare(q).get() as { n: number }).n;
      return json(res, 200, { cursor: D.getCursor(db), vaults: c("SELECT COUNT(*) n FROM vaults"), events: c("SELECT COUNT(*) n FROM events"), loans: c("SELECT COUNT(*) n FROM loans") });
    }
    if (p[0] === "vaults" && p.length === 1) return json(res, 200, D.listVaults(db));
    if (p[0] === "vaults" && p.length === 2) {
      const v = D.getVault(db, p[1]);
      if (!v) return json(res, 404, { error: "unknown vault" });
      return json(res, 200, { vault: v, history: D.floorHistory(db, p[1]), loans: D.openLoans(db, p[1]), events: D.recentEvents(db, { mint: p[1], limit: 50 }) });
    }
    if (url.pathname === "/events") return json(res, 200, D.recentEvents(db, { mint: url.searchParams.get("mint") ?? undefined, limit }));
    if (url.pathname === "/ledger") return json(res, 200, D.ledgerRows(db, limit));
    if (p[0] === "creators" && p.length === 2) {
      const vaults = (D.listVaults(db) as { creator: string | null }[]).filter((v) => v.creator === p[1]);
      return json(res, 200, { creator: p[1], owedLamports: D.creatorBalance(db, p[1]).toString(), vaults });
    }
    return json(res, 404, { error: "not found" });
  } catch (e) {
    return json(res, 500, { error: (e as Error).message });
  }
});

server.listen(PORT, () => console.log(`indexer on :${PORT}`));
await run("startup");
setInterval(() => void run("poll"), POLL_MS);
