// BATS keeper, local Node host (production runs these jobs as cron triggers in workers/bats).
//   RPC_URL  KEEPER_KEY (base58; also the DBC feeClaimer)  DBC_CONFIG  DB_PATH (shared with the indexer)
//   node apps/keeper/src/main.ts                 run forever
//   node apps/keeper/src/main.ts --once [job]    one pass: settle | route | payout | all (default)
// Schedules: settle every 10 min, route every 15 min, payouts hourly.
// Payouts: creators are paid once their held share reaches PAYOUT_MIN_SOL (default 0.01), never dipping
// the keeper below PAYOUT_RESERVE_SOL (default 0.05) so it can keep paying transaction fees.
import * as D from "@bats/db";
import { makeCtx, requireEnv } from "./ctx.ts";
import { payoutJob, routeJob, settleJob } from "./jobs.ts";

const c = makeCtx(process.env, await D.openSqlite(requireEnv("DB_PATH")));
const sol = (name: string, dflt: number) => BigInt(Math.round(Number(process.env[name] ?? dflt) * 1e9));
const PAYOUT_MIN = sol("PAYOUT_MIN_SOL", 0.01);
const PAYOUT_RESERVE = sol("PAYOUT_RESERVE_SOL", 0.05);

const jobs = {
  settle: () => settleJob(c),
  route: () => routeJob(c),
  payout: () => payoutJob(c, PAYOUT_MIN, PAYOUT_RESERVE),
};
type Job = keyof typeof jobs;

const busy = new Set<Job>();
async function run(job: Job) {
  if (busy.has(job)) return; // never overlap the same job
  busy.add(job);
  try {
    const n = await jobs[job]();
    c.log(`${job}: ${n}`);
  } catch (e) {
    c.log(`${job} crashed: ${(e as Error).message}`);
  } finally {
    busy.delete(job);
  }
}

const args = process.argv.slice(2);
if (args.includes("--once")) {
  const which = args.find((a) => a in jobs) as Job | undefined;
  for (const j of which ? [which] : (["settle", "route", "payout"] as Job[])) await run(j);
  process.exit(0);
}
c.log(`keeper ${c.keeper.publicKey.toBase58()} starting`);
await run("settle");
await run("route");
await run("payout");
setInterval(() => void run("settle"), 10 * 60_000);
setInterval(() => void run("route"), 15 * 60_000);
setInterval(() => void run("payout"), 60 * 60_000);
