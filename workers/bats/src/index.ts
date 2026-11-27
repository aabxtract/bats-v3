// BATS on Cloudflare: one Worker hosts the indexer (HTTP API + Helius webhook) and runs the keeper on cron.
// One cron trigger ("* * * * *") dispatches by minute so the account's cron-trigger limit isn't an issue:
//   every minute  indexer catch-up      :00 :10 :20 ...  settle      :05 :15 :25 ...  refresh all vaults
//   :00 :15 :30 :45  fee routing        :00              creator payouts
import * as D from "@bats/db";
import { catchUp, refreshVaults } from "@bats/indexer/indexer";
import { handleApi } from "@bats/indexer/api";
import { makeCtx } from "@bats/keeper/ctx";
import { payoutJob, routeJob, settleJob } from "@bats/keeper/jobs";
import { onUpdate } from "@bats/bots/telegram";

export interface Env {
  DB: D1Database;
  // vars (wrangler.jsonc)
  DBC_CONFIG: string;
  INDEX_BATCH?: string;
  PAYOUT_MIN_SOL?: string;
  PAYOUT_RESERVE_SOL?: string;
  // secrets (wrangler secret put)
  RPC_URL: string;
  KEEPER_KEY: string;
  HELIUS_WEBHOOK_SECRET: string;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_WEBHOOK_SECRET?: string;
  SITE_URL: string;
  /** Devnet points campaign start (unix seconds) and the bot's username; unset on mainnet = points off. */
  POINTS_START?: string;
  TELEGRAM_BOT_USERNAME?: string;
}

const pointsStart = (env: Env) => (env.POINTS_START ? Number(env.POINTS_START) : undefined);

async function index(env: Env, reason: string) {
  const r = await catchUp(env.RPC_URL, D.d1(env.DB), Number(env.INDEX_BATCH ?? 20));
  if (r.transactions) console.log(`${reason}: ${r.transactions} txs, ${r.events} events, ${r.vaults} vaults${r.more ? " (more pending)" : ""}`);
  return r;
}

const lamports = (v: string | undefined, dflt: number) => BigInt(Math.round(Number(v ?? dflt) * 1e9));

async function keeper(env: Env, job: "settle" | "route" | "payout") {
  const c = makeCtx(env as unknown as Record<string, string>, D.d1(env.DB));
  const n =
    job === "settle" ? await settleJob(c)
    : job === "route" ? await routeJob(c)
    : await payoutJob(c, lamports(env.PAYOUT_MIN_SOL, 0.01), lamports(env.PAYOUT_RESERVE_SOL, 0.05));
  console.log(`${job}: ${n}`);
}

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);
    if (req.method === "POST" && url.pathname === "/telegram/webhook") {
      // Telegram sends the secret_token we registered in this header.
      const ok = !!env.TELEGRAM_BOT_TOKEN && !!env.TELEGRAM_WEBHOOK_SECRET && req.headers.get("x-telegram-bot-api-secret-token") === env.TELEGRAM_WEBHOOK_SECRET;
      if (!ok) return new Response("unauthorized", { status: 401 });
      const update = await req.json().catch(() => ({}));
      ctx.waitUntil(onUpdate({ db: D.d1(env.DB), site: env.SITE_URL, token: env.TELEGRAM_BOT_TOKEN!, pointsStart: pointsStart(env) }, update as never).catch((e) => console.error("telegram:", (e as Error).message)));
      return new Response("ok");
    }
    return handleApi(req, {
      db: D.d1(env.DB),
      webhookSecret: env.HELIUS_WEBHOOK_SECRET ?? "",
      points: pointsStart(env) !== undefined ? { start: pointsStart(env)!, bot: env.TELEGRAM_BOT_USERNAME ?? "BATSpad_bot" } : undefined,
      trigger: () => ctx.waitUntil(index(env, "webhook").catch((e) => console.error("webhook index failed:", (e as Error).message))),
    });
  },

  async scheduled(ev: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    const minute = new Date(ev.scheduledTime).getUTCMinutes();
    const tasks: Promise<unknown>[] = [index(env, "cron")];
    if (minute % 10 === 0) tasks.push(keeper(env, "settle"));
    if (minute % 10 === 5) tasks.push(refreshVaults(env.RPC_URL, D.d1(env.DB)).then((r) => r.changed && console.log(`refresh: ${r.changed}/${r.checked} vaults changed`)));
    if (minute % 15 === 0) tasks.push(keeper(env, "route"));
    if (minute === 0) tasks.push(keeper(env, "payout"));
    const results = await Promise.allSettled(tasks);
    for (const r of results) if (r.status === "rejected") console.error("job failed:", (r.reason as Error)?.message ?? r.reason);
    void ctx;
  },
};
