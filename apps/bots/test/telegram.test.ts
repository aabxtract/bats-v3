import { test } from "node:test";
import assert from "node:assert/strict";
import * as D from "@bats/db";
import { handle, parseCommand } from "../src/telegram.ts";

const MINT = "4Pbc6t158y9D9jCuQbw9QahKP6PjSvCYWybSDEMV6oKT";

async function ctx() {
  const db = await D.openSqlite(":memory:");
  await D.upsertVault(db, {
    mint: MINT, vault: "V", tokenProgram: "T", creator: "C", floorBps: 5000, backing: "2500000000", liquid: "2000000000",
    debt: "500000000", supply: "1000000000000000", decimals: 6, floorPerToken: 2.5e-9, createdAt: 0, updatedSlot: 1,
  });
  await D.setVaultMeta(db, MINT, "Bats Two", "BTWO");
  return { db, site: "https://bats.example/" };
}

test("parses commands with bot suffix", () => {
  assert.deepEqual(parseCommand("/back@BatsBot $btwo 2"), { cmd: "back", args: ["$btwo", "2"] });
  assert.equal(parseCommand("hello"), null);
});

test("floor by ticker and by mint", async () => {
  const c = await ctx();
  const r = (await handle(c, "/floor $btwo"))!;
  assert.match(r, /\$BTWO/);
  assert.match(r, /Backing: 2\.5 SOL/);
  assert.match(r, /50% of trading fees/);
  assert.match(r, new RegExp(`https://bats.example/t/${MINT}`));
  assert.match((await handle(c, `/floor ${MINT}`))!, /\$BTWO/);
  assert.match((await handle(c, "/floor NOPE"))!, /No BATS floor/);
});

test("action links are prefilled and bounded", async () => {
  const c = await ctx();
  assert.match((await handle(c, "/back BTWO 2"))!, /\?action=back&amount=2$/);
  assert.match((await handle(c, "/back BTWO -5"))!, /\?action=back$/);
  assert.match((await handle(c, "/borrow BTWO"))!, /\?action=borrow$/);
  assert.match((await handle(c, "/launch lazy Lazy Cat"))!, /\/launch\?symbol=LAZY&name=Lazy\+Cat$/);
  assert.match((await handle(c, "/launch <b>"))!, /Usage/);
  assert.equal(await handle(c, "/unknown"), null);
});
