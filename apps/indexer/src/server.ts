// Local Node host for the indexer (the production host is the Cloudflare Worker in workers/bats).
//   RPC_URL=... DB_PATH=./bats.db HELIUS_WEBHOOK_SECRET=... PORT=8788 node apps/indexer/src/server.ts
import { createServer } from "node:http";
import * as D from "@bats/db";
import { catchUp } from "./indexer.ts";
import { handleApi } from "./api.ts";

function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing required env var: ${name}`);
  return v;
}
const RPC_URL = requireEnv("RPC_URL");
const db = await D.openSqlite(requireEnv("DB_PATH"));
const secret = requireEnv("HELIUS_WEBHOOK_SECRET");

let running: Promise<unknown> | null = null;
function run(reason: string) {
  running ??= (async () => {
    try {
      for (;;) {
        const r = await catchUp(RPC_URL, db);
        if (r.transactions) console.log(`${new Date().toISOString()} ${reason}: ${r.transactions} txs, ${r.events} events, ${r.vaults} vaults`);
        if (!r.more) break;
      }
    } catch (e) {
      console.error(`${reason} failed:`, (e as Error).message);
    }
  })().finally(() => { running = null; });
  return running;
}

createServer(async (req, res) => {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const r = await handleApi(
    new Request(`http://localhost${req.url}`, { method: req.method, headers: req.headers as HeadersInit, body: ["GET", "HEAD"].includes(req.method ?? "GET") ? undefined : Buffer.concat(chunks) }),
    { db, webhookSecret: secret, trigger: () => void run("webhook") },
  );
  res.writeHead(r.status, Object.fromEntries(r.headers));
  res.end(Buffer.from(await r.arrayBuffer()));
}).listen(Number(requireEnv("PORT")), () => console.log(`indexer on :${process.env.PORT}`));

await run("startup");
setInterval(() => void run("poll"), 60_000);
