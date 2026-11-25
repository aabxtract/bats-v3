import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSigner } from "@solana/kit";
import * as B from "@bats/sdk";
import * as D from "@bats/db";
import { parseFloorIx, type RawIx } from "../src/parse.ts";

const raw = (ix: { programAddress: string; accounts?: readonly { address: string }[]; data?: Uint8Array }): RawIx => ({
  programId: ix.programAddress, accounts: (ix.accounts ?? []).map((a) => a.address), data: Uint8Array.from(ix.data ?? []),
});
const addr = async () => (await generateKeyPairSigner()).address;

test("parses every user-facing instruction from the SDK builders", async () => {
  const [w, mint, vault, loan, cfg, t, creator] = await Promise.all(Array.from({ length: 7 }, addr));
  const tp = B.TOKEN_PROGRAM;
  const la = await addr();
  const cases: [ReturnType<typeof parseFloorIx>, Partial<NonNullable<ReturnType<typeof parseFloorIx>>>][] = [
    [parseFloorIx(raw(B.initVaultIx({ payer: w, config: cfg, vault, mint, tokenProgram: tp, floorBps: 0 }))), { kind: "attach", mint, wallet: w }],
    [parseFloorIx(raw(B.initVaultIx({ payer: w, config: cfg, vault, mint, tokenProgram: tp, floorBps: 5000, launchpad: { launchAuthority: la, creator } }))), { kind: "launch", mint, amount: 5000n }],
    [parseFloorIx(raw(B.depositIx({ depositor: w, config: cfg, vault, lamports: 123n }))), { kind: "back", vault, amount: 123n, mint: null }],
    [parseFloorIx(raw(B.redeemIx({ holder: w, holderToken: t, mint, vault, config: cfg, treasury: t, tokenProgram: tp, amount: 9n }))), { kind: "redeem", mint, amount: 9n }],
    [parseFloorIx(raw(B.borrowIx({ borrower: w, borrowerToken: t, escrow: t, mint, vault, loan, config: cfg, treasury: t, creator: t, tokenProgram: tp, collateral: 77n, termSecs: 86_400n }))), { kind: "borrow", mint, amount: 77n, termSecs: 86_400 }],
    [parseFloorIx(raw(B.repayIx({ borrower: w, borrowerToken: t, escrow: t, mint, vault, loan, tokenProgram: tp }))), { kind: "repay", mint, wallet: w }],
    [parseFloorIx(raw(B.extendIx({ borrower: w, vault, loan, config: cfg, treasury: t, creator: t, termSecs: 172_800n }))), { kind: "extend", vault, termSecs: 172_800 }],
    [parseFloorIx(raw(B.settleIx({ caller: t, vault, loan, escrow: t, mint, borrower: w, tokenProgram: tp }))), { kind: "settle", mint, wallet: w }],
    [parseFloorIx(raw(B.setCreatorIx({ admin: t, config: cfg, vault, creator }))), { kind: "set_creator", vault, wallet: creator }],
  ];
  for (const [got, want] of cases) {
    assert.ok(got, `parsed ${want.kind}`);
    for (const [k, v] of Object.entries(want)) assert.deepEqual((got as Record<string, unknown>)[k], v, `${want.kind}.${k}`);
  }
  assert.equal(parseFloorIx({ programId: B.TOKEN_PROGRAM, accounts: [], data: new Uint8Array([3]) }), null);
});

test("db: ledger balances and cursor", async () => {
  const db = await D.openSqlite(":memory:");
  await D.setCursor(db, "sigA", 10);
  await D.setCursor(db, "sigB", 11);
  assert.deepEqual({ ...(await D.getCursor(db)) }, { sig: "sigB", slot: 11 });
  await D.addLedger(db, { job: "route", mint: "m", creator: "c", fee: 100n, toFloor: 50n, creatorHeld: 50n, sig: "s1" });
  await D.addLedger(db, { job: "route", mint: "m", creator: "c", fee: 100n, toFloor: 50n, creatorHeld: 50n, sig: "s1" }); // duplicate sig ignored
  await D.addLedger(db, { job: "route_graduated", mint: "m", creator: "c", creatorHeld: 30n, sig: "s2" });
  await D.addLedger(db, { job: "payout", creator: "c", paid: 60n, sig: "s3" });
  assert.equal(await D.creatorBalance(db, "c"), 20n);
  assert.equal(await D.creatorBalance(db, "nobody"), 0n);
});

