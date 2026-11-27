import { test } from "node:test";
import assert from "node:assert/strict";
import bs58 from "bs58";
import { generateKeyPairSigner, signBytes } from "@solana/kit";
import * as D from "@bats/db";
import { handleApi } from "../src/api.ts";

const post = (db: D.Db, wallet: string, body: unknown) =>
  handleApi(new Request(`http://x/creators/${wallet}/payout`, { method: "POST", body: JSON.stringify(body) }), { db, webhookSecret: "x".repeat(32), trigger: () => {} });

test("payout preference needs the creator's own signature", async () => {
  const db = await D.openSqlite(":memory:");
  const creator = await generateKeyPairSigner();
  const other = await generateKeyPairSigner();
  const ts = Math.floor(Date.now() / 1000);
  const msg = new TextEncoder().encode(D.payoutPrefMessage(creator.address, true, ts));
  const good = bs58.encode(await signBytes(creator.keyPair.privateKey, msg));
  const wrongSigner = bs58.encode(await signBytes(other.keyPair.privateKey, msg));

  assert.equal((await post(db, creator.address, { private: true, ts, signature: wrongSigner })).status, 401);
  assert.equal((await post(db, creator.address, { private: false, ts, signature: good })).status, 401); // signed "private", claims "public"
  assert.equal((await post(db, creator.address, { private: true, ts: ts - 3600, signature: good })).status, 400); // stale
  assert.equal((await post(db, creator.address, { private: true, ts, signature: good })).status, 200);
  assert.deepEqual([...(await D.privateCreators(db))], [creator.address]);

  const r = await handleApi(new Request(`http://x/creators/${creator.address}`), { db, webhookSecret: "x".repeat(32), trigger: () => {} });
  assert.equal(((await r.json()) as { privatePayouts: boolean }).privatePayouts, true);
});
