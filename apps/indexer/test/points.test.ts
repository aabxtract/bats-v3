import { test } from "node:test";
import assert from "node:assert/strict";
import bs58 from "bs58";
import { generateKeyPairSigner, signBytes } from "@solana/kit";
import * as D from "@bats/db";
import { handleApi } from "../src/api.ts";
import { handle } from "../../bots/src/telegram.ts";

const START = 1_795_737_600;
const DAY = 86_400;
const deps = (db: D.Db) => ({ db, webhookSecret: "x".repeat(32), trigger: () => {}, points: { start: START, bot: "BATSpad_bot" } });
const api = (db: D.Db, path: string, body?: unknown) =>
  handleApi(new Request(`http://x${path}`, body ? { method: "POST", body: JSON.stringify(body) } : {}), deps(db));

let n = 0;
const ev = (db: D.Db, wallet: string, kind: string, t: number, ok = true) =>
  D.insertEvent(db, { sig: `s${n++}`, ix: 0, slot: n, blockTime: t, kind, mint: "M", wallet, amount: null, termSecs: null, ok });

async function join(db: D.Db, ref: string | null = null) {
  const w = await generateKeyPairSigner();
  const ts = Math.floor(Date.now() / 1000);
  const sig = bs58.encode(await signBytes(w.keyPair.privateKey, new TextEncoder().encode(D.pointsJoinMessage(w.address, ref, ts))));
  const r = await api(db, "/points/join", { wallet: w.address, ref, ts, signature: sig });
  assert.equal(r.status, 200);
  const j = (await r.json()) as { refCode: string; telegramLink: string };
  return { wallet: w.address, refCode: j.refCode, linkCode: j.telegramLink.split("start=link_")[1] };
}

test("scoring: per-action points, daily cap, active days, quests", () => {
  const rows: D.DailyCount[] = [
    { wallet: "A", kind: "borrow", day: 1, n: 5 }, // capped at 3 -> 150
    { wallet: "A", kind: "repay", day: 1, n: 1 }, //  60
    { wallet: "A", kind: "repay", day: 2, n: 1 }, //  60
    { wallet: "A", kind: "settle", day: 2, n: 9 }, // not a scored action
  ];
  const [a] = D.score(rows);
  assert.equal(a.actions, 270);
  assert.equal(a.days, 2 * D.ACTIVE_DAY_POINTS);
  assert.deepEqual(a.questsDone, ["borrow", "repay"]);
  assert.equal(a.quests, 200);
  assert.equal(a.total, 270 + 40 + 200);
});

test("join needs the wallet's signature; only Telegram-linked wallets earn; referrals pay 10%", async () => {
  const db = await D.openSqlite(":memory:");

  // A forged join (signed by someone else) is refused.
  const w = await generateKeyPairSigner(), other = await generateKeyPairSigner();
  const ts = Math.floor(Date.now() / 1000);
  const forged = bs58.encode(await signBytes(other.keyPair.privateKey, new TextEncoder().encode(D.pointsJoinMessage(w.address, null, ts))));
  assert.equal((await api(db, "/points/join", { wallet: w.address, ts, signature: forged })).status, 401);

  const alice = await join(db);
  const bob = await join(db, alice.refCode);
  await ev(db, bob.wallet, "lend", START + 10);
  await ev(db, bob.wallet, "lend", START + 20, false); // failed tx: ignored
  await ev(db, bob.wallet, "lend", START - 10); // before the campaign: ignored
  await ev(db, alice.wallet, "back", START + DAY);

  // Nobody linked Telegram yet: no one earns.
  assert.equal((await D.leaderboard(db, START)).length, 0);

  const ctx = { db, site: "https://devnet.usebats.xyz", pointsStart: START };
  assert.match((await handle(ctx, `/start link_${bob.linkCode}`, { id: 7, username: "bob" }))!, /Linked to wallet/);
  assert.match((await handle(ctx, `/start link_${alice.linkCode}`, { id: 7 }))!, /already linked to another wallet/); // one wallet per Telegram
  assert.match((await handle(ctx, "/start link_NOPE", { id: 8 }))!, /expired or is wrong/);

  // Bob earns; Alice's referral share needs Alice to be verified too.
  let board = await D.leaderboard(db, START);
  assert.deepEqual(board.map((s) => [s.wallet, s.total]), [[bob.wallet, 40 + 20 + 100]]);

  assert.match((await handle(ctx, `/start link_${alice.linkCode}`, { id: 9 }))!, /Linked/);
  board = await D.leaderboard(db, START);
  const a = board.find((s) => s.wallet === alice.wallet)!;
  assert.equal(a.referral, 16); // 10% of Bob's 160
  assert.equal(a.total, 30 + 20 + 50 + 16);

  const me = (await (await api(db, `/points/${alice.wallet}`)).json()) as { rank: number; referrals: number; linked: boolean; total: number };
  assert.deepEqual([me.rank, me.referrals, me.linked, me.total], [2, 1, true, 116]);
  assert.match((await handle(ctx, "/points", { id: 7 }))!, /160 points<\/b> · rank #1 of 2/);
});

test("points API is off unless configured (mainnet)", async () => {
  const db = await D.openSqlite(":memory:");
  const r = await handleApi(new Request("http://x/points/leaderboard"), { db, webhookSecret: "x".repeat(32), trigger: () => {} });
  assert.equal(r.status, 404);
});
