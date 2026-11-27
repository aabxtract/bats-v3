// Runs the compiled floor program (.so) in LiteSVM and walks the guide's devnet checklist.
// Build first: `pnpm build:program` (copies the .so to programs/floor/target/deploy/).
import { test, describe, before } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { Clock, FailedTransactionMetadata, LiteSVM } from "litesvm";
import {
  appendTransactionMessageInstructions, createTransactionMessage, generateKeyPairSigner, getAddressEncoder, lamports,
  pipe, setTransactionMessageFeePayerSigner, signTransactionMessageWithSigners, type Address, type Instruction,
  type KeyPairSigner,
} from "@solana/kit";
import * as B from "../src/index.ts";

const SO = fileURLToPath(new URL("../../../programs/floor/target/deploy/bats_floor.so", import.meta.url));
const enc = getAddressEncoder();
const DAY = 86_400n;
const SOL = 1_000_000_000n;

// ---------- harness ----------
let svm: LiteSVM;
let admin: KeyPairSigner, treasury: KeyPairSigner, alice: KeyPairSigner, bob: KeyPairSigner, creator: KeyPairSigner, launcher: KeyPairSigner;
let config: Address;

async function send(signers: KeyPairSigner[], ixs: Instruction[]) {
  svm.expireBlockhash();
  const tx = await pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayerSigner(signers[0], m),
    (m) => svm.setTransactionMessageLifetimeUsingLatestBlockhash(m),
    (m) => appendTransactionMessageInstructions(ixs, m),
    (m) => signTransactionMessageWithSigners(m),
  );
  // extra signers (e.g. a separate borrower) are attached via the signer objects inside the instruction metas
  return svm.sendTransaction(tx);
}
async function ok(signers: KeyPairSigner[], ixs: Instruction[]) {
  const r = await send(signers, ixs);
  if (r instanceof FailedTransactionMetadata) assert.fail(`tx failed: ${r.toString()}\n${r.meta().logs().join("\n")}`);
  return r;
}
async function fails(signers: KeyPairSigner[], ixs: Instruction[], code?: number) {
  const r = await send(signers, ixs);
  assert.ok(r instanceof FailedTransactionMetadata, "expected failure");
  if (code !== undefined) {
    const logs = r.meta().logs().join("\n");
    assert.match(logs, new RegExp(`custom program error: 0x${code.toString(16)}\\b`), `expected ${B.ERRORS[code]}:\n${logs}`);
  }
}
const bal = (a: Address) => svm.getBalance(a) ?? 0n;
const raw = (a: Address) => { const x = svm.getAccount(a); return x.exists ? x : null; };
const fetcher: B.Fetcher = async (as) => as.map((address) => {
  const a = raw(address);
  return a ? { address, lamports: a.lamports, owner: a.programAddress, data: a.data as Uint8Array } : null;
});
function warp(secs: bigint) {
  const c = svm.getClock();
  svm.setClock(new Clock(c.slot + 1n, c.epochStartTimestamp, c.epoch, c.leaderScheduleEpoch, c.unixTimestamp + secs));
}
function put(address: Address, owner: Address, data: Uint8Array, lam?: bigint) {
  svm.setAccount({ address, programAddress: owner, data, executable: false, lamports: lamports(lam ?? svm.minimumBalanceForRentExemption(BigInt(data.length))), space: BigInt(data.length) });
}

// ---------- fake mints / token accounts ----------
interface MintOpts { supply: bigint; decimals?: number; mintAuth?: boolean; freezeAuth?: boolean; t22Ext?: number[]; metadata?: boolean }
async function makeMint(o: MintOpts): Promise<{ mint: Address; tp: Address }> {
  const mint = (await generateKeyPairSigner()).address;
  const base = new Uint8Array(82);
  const dv = new DataView(base.buffer);
  if (o.mintAuth) { dv.setUint32(0, 1, true); base.set(enc.encode(admin.address), 4); }
  dv.setBigUint64(36, o.supply, true);
  base[44] = o.decimals ?? 6;
  base[45] = 1;
  if (o.freezeAuth) { dv.setUint32(46, 1, true); base.set(enc.encode(admin.address), 50); }
  const t22 = o.metadata || (o.t22Ext && o.t22Ext.length > 0);
  if (!t22) { put(mint, B.TOKEN_PROGRAM, base); return { mint, tp: B.TOKEN_PROGRAM }; }
  const tlv: number[] = [];
  const pushExt = (t: number, body: Uint8Array) => { tlv.push(t & 255, t >> 8, body.length & 255, body.length >> 8, ...body); };
  if (o.metadata) {
    pushExt(18, Uint8Array.from([...enc.encode(admin.address), ...enc.encode(mint)]));
    const str = (s: string) => { const b = new TextEncoder().encode(s); return [b.length, 0, 0, 0, ...b]; };
    pushExt(19, Uint8Array.from([...enc.encode(admin.address), ...enc.encode(mint), ...str("Test"), ...str("TST"), ...str("https://x"), 0, 0, 0, 0]));
  }
  for (const t of o.t22Ext ?? []) pushExt(t, new Uint8Array(t === 1 ? 108 : t === 12 ? 32 : t === 14 ? 64 : 32));
  const d = new Uint8Array(166 + tlv.length);
  d.set(base, 0); d[165] = 1; d.set(tlv, 166);
  put(mint, B.TOKEN_2022_PROGRAM, d);
  return { mint, tp: B.TOKEN_2022_PROGRAM };
}
async function giveTokens(owner: Address, mint: Address, tp: Address, amount: bigint) {
  const d = new Uint8Array(165);
  d.set(enc.encode(mint), 0); d.set(enc.encode(owner), 32);
  new DataView(d.buffer).setBigUint64(64, amount, true);
  d[108] = 1;
  const a = await B.ata(owner, mint, tp);
  put(a, tp, d);
  return a;
}
const tokenBal = (a: Address) => { const x = raw(a); return x ? new DataView((x.data as Uint8Array).buffer, (x.data as Uint8Array).byteOffset).getBigUint64(64, true) : 0n; };
const supplyOf = (m: Address) => new DataView((raw(m)!.data as Uint8Array).buffer, (raw(m)!.data as Uint8Array).byteOffset).getBigUint64(36, true);

async function attach(payer: KeyPairSigner, mint: Address, tp: Address, floorBps = 0) {
  const ixs = await B.attachIxs({ payer: payer.address, mint, tokenProgram: tp, floorBps });
  // attach instructions need the payer as a signer object for kit's signing
  return ok([payer], withSigner(ixs, payer));
}
/** kit signs only accounts that carry a signer object; attach it to the matching metas. */
function withSigner(ixs: Instruction[], ...signers: KeyPairSigner[]): Instruction[] {
  return ixs.map((ix) => ({
    ...ix,
    accounts: ix.accounts?.map((m) => {
      const s = signers.find((x) => x.address === m.address);
      return s && (m.role === 2 || m.role === 3) ? { ...m, signer: s } : m;
    }),
  })) as Instruction[];
}
const view = async (mint: Address) => (await B.loadVault(fetcher, mint))!;

// ---------- setup ----------
before(async () => {
  svm = new LiteSVM();
  [admin, treasury, alice, bob, creator, launcher] = await Promise.all(Array.from({ length: 6 }, () => generateKeyPairSigner()));
  for (const s of [admin, treasury, alice, bob, creator]) svm.airdrop(s.address, lamports(1_000n * SOL));
  svm.addProgramFromFile(B.FLOOR_PROGRAM, SO);
  // ProgramData account naming `admin` as upgrade authority (as `solana program deploy` would)
  const pd = new Uint8Array(45);
  pd[0] = 3; pd[12] = 1; pd.set(enc.encode(admin.address), 13);
  put(await B.programDataPda(), B.BPF_LOADER_UPGRADEABLE, pd);
  config = await B.configPda();
  const c = new Clock(1000n, 0n, 0n, 0n, 1_800_000_000n);
  svm.setClock(c);
});

describe("config", () => {
  test("init_config rejects anyone but the upgrade authority", async () => {
    await fails([alice], withSigner([B.initConfigIx({ admin: alice.address, config, programData: await B.programDataPda(), treasury: treasury.address, maxBacking: 0n, launchAuthority: launcher.address })], alice), 16);
  });
  test("init_config by upgrade authority", async () => {
    await ok([admin], withSigner([B.initConfigIx({ admin: admin.address, config, programData: await B.programDataPda(), treasury: treasury.address, maxBacking: 0n, launchAuthority: launcher.address })], admin));
    const cfg = B.decodeConfig(raw(config)!.data as Uint8Array);
    assert.equal(cfg.admin, admin.address);
    assert.equal(cfg.treasury, treasury.address);
  });
  test("set_config / set_admin are admin-only", async () => {
    await fails([alice], withSigner([B.setConfigIx({ admin: alice.address, config, treasury: alice.address, maxBacking: 0n, paused: true, launchAuthority: launcher.address })], alice), 16);
    await fails([alice], withSigner([B.setAdminIx({ admin: alice.address, config, newAdmin: alice.address })], alice), 16);
  });
});

describe("attach", () => {
  test("SPL token and Token-2022 with metadata both attach", async () => {
    const a = await makeMint({ supply: 1_000_000_000_000n });
    await attach(alice, a.mint, a.tp);
    const b = await makeMint({ supply: 1_000_000_000_000n, metadata: true });
    await attach(alice, b.mint, b.tp);
    const v = await view(b.mint);
    assert.equal(v.vault.tokenProgram, B.TOKEN_2022_PROGRAM);
    assert.equal(v.floor.backing, 0n);
  });
  test("rejects live mint authority, freeze authority, and disallowed extensions", async () => {
    for (const [o, code] of [
      [{ mintAuth: true }, 4], [{ freezeAuth: true }, 5],
      [{ t22Ext: [12] }, 6], [{ t22Ext: [1] }, 6], [{ t22Ext: [14] }, 6], [{ metadata: true, t22Ext: [14] }, 6],
    ] as [Partial<MintOpts>, number][]) {
      const m = await makeMint({ supply: 1_000_000n, ...o });
      await fails([alice], withSigner(await B.attachIxs({ payer: alice.address, mint: m.mint, tokenProgram: m.tp }), alice), code);
    }
  });
  test("bad floor share rejected", async () => {
    const m = await makeMint({ supply: 1_000_000n });
    await fails([alice], withSigner(await B.attachIxs({ payer: alice.address, mint: m.mint, tokenProgram: m.tp, floorBps: 1999 }), alice), 18);
  });
  test("launchpad vault needs the launch authority and records the creator", async () => {
    const m = await makeMint({ supply: 1_000_000n });
    // no launch authority account at all
    await fails([alice], withSigner(await B.attachIxs({ payer: alice.address, mint: m.mint, tokenProgram: m.tp, floorBps: 5000 }), alice));
    // wrong signer posing as launch authority
    await fails([alice], withSigner(await B.attachIxs({ payer: alice.address, mint: m.mint, tokenProgram: m.tp, floorBps: 5000, launchpad: { launchAuthority: bob.address, creator: alice.address } }), alice, bob), 16);
    await ok([alice], withSigner(await B.attachIxs({ payer: alice.address, mint: m.mint, tokenProgram: m.tp, floorBps: 5000, launchpad: { launchAuthority: launcher.address, creator: alice.address } }), alice, launcher));
    const v = await view(m.mint);
    assert.equal(v.vault.floorBps, 5000);
    assert.equal(v.vault.creator, alice.address);
    assert.equal(v.config.launchAuthority, launcher.address);
  });
  test("pre-funded vault address can't block attach, and the SOL becomes backing", async () => {
    const m = await makeMint({ supply: 1_000_000n });
    const v = await B.vaultPda(m.mint);
    svm.airdrop(v, lamports(5n * SOL));
    await attach(bob, m.mint, m.tp);
    assert.equal((await view(m.mint)).floor.backing, 5n * SOL - svm.minimumBalanceForRentExemption(BigInt(B.VAULT_LEN)));
  });
});

describe("back + redeem", () => {
  test("payout = amount x floor x 98%, treasury 0.5%, floor rises", async () => {
    const { mint, tp } = await makeMint({ supply: 1_000_000_000_000n });
    await attach(alice, mint, tp);
    await ok([bob], withSigner(await B.backIxs({ depositor: bob.address, mint, lamports: 10n * SOL }), bob));
    const holderAta = await giveTokens(alice.address, mint, tp, 1_000_000_000_000n);
    const v0 = await view(mint);
    assert.equal(v0.floor.backing, 10n * SOL);
    const amount = 100_000_000_000n; // 10% of supply
    const { ixs, quote } = await B.redeemIxs(v0, { holder: alice.address, amount });
    const [a0, t0] = [bal(alice.address), bal(treasury.address)];
    await ok([alice], withSigner(ixs, alice));
    assert.equal(quote.toHolder, (1n * SOL * 98n) / 100n);
    assert.equal(bal(treasury.address) - t0, SOL / 200n);
    assert.ok(bal(alice.address) - a0 >= quote.toHolder - 10_000n); // minus tx fee
    assert.equal(tokenBal(holderAta), 900_000_000_000n);
    const v1 = await view(mint);
    assert.equal(v1.floor.supply, 900_000_000_000n);
    assert.ok(v1.floor.floor > v0.floor.floor);
  });
});

describe("loans", () => {
  let mint: Address, tp: Address;
  before(async () => {
    ({ mint, tp } = await makeMint({ supply: 1_000_000_000_000n, metadata: true })); // Token-2022 path
    await attach(alice, mint, tp);
    await ok([bob], withSigner(await B.backIxs({ depositor: bob.address, mint, lamports: 100n * SOL }), bob));
    await giveTokens(alice.address, mint, tp, 400_000_000_000n);
    await giveTokens(bob.address, mint, tp, 600_000_000_000n);
    await ok([admin], withSigner([B.setCreatorIx({ admin: admin.address, config, vault: await B.vaultPda(mint), creator: creator.address })], admin));
  });

  test("set_creator works once", async () => {
    await fails([admin], withSigner([B.setCreatorIx({ admin: admin.address, config, vault: await B.vaultPda(mint), creator: bob.address })], admin), 17);
  });

  test("bad terms rejected", async () => {
    const v = await view(mint);
    for (const t of [DAY - 1n, 30n * DAY + 1n]) {
      const { ixs } = await B.borrowIxs(v, { borrower: alice.address, collateral: 10_000_000_000n, termSecs: t });
      await fails([alice], withSigner(ixs, alice), 12);
    }
  });

  test("borrow: escrow gets tokens, payout = 90% floor value - 2%, splits, debt up, floor up", async () => {
    const v = await view(mint);
    const collateral = 100_000_000_000n; // 10% of supply -> 10 SOL floor value
    const { ixs, quote } = await B.borrowIxs(v, { borrower: alice.address, collateral, termSecs: 7n * DAY });
    const [a0, t0, c0] = [bal(alice.address), bal(treasury.address), bal(creator.address)];
    await ok([alice], withSigner(ixs, alice));
    assert.equal(quote.principal, 9n * SOL);
    assert.equal(quote.toBorrower, 9n * SOL - (9n * SOL * 2n) / 100n);
    assert.equal(bal(treasury.address) - t0, (9n * SOL) / 200n);
    assert.equal(bal(creator.address) - c0, (9n * SOL) / 200n);
    assert.ok(bal(alice.address) - a0 > quote.toBorrower - 5_000_000n); // minus loan rent + fees
    assert.equal(tokenBal(await B.ata(v.vaultAddress, mint, tp)), collateral);
    const v1 = await view(mint);
    assert.equal(v1.vault.debt, 9n * SOL);
    assert.ok(v1.floor.floor >= v.floor.floor);
    const loan = (await B.loadLoan(fetcher, mint, alice.address))!;
    assert.equal(loan.principal, 9n * SOL);
    assert.equal(loan.collateral, collateral);
  });

  test("second loan for same wallet rejected", async () => {
    const { ixs } = await B.borrowIxs(await view(mint), { borrower: alice.address, collateral: 1_000_000_000n, termSecs: DAY });
    await fails([alice], withSigner(ixs, alice), 13);
  });

  test("debt cap: borrow above 50% of backing rejected", async () => {
    // backing ~100.x SOL, debt 9 -> bob can't borrow 45 more SOL
    const { ixs } = await B.borrowIxs(await view(mint), { borrower: bob.address, collateral: 500_000_000_000n, termSecs: DAY });
    await fails([bob], withSigner(ixs, bob), 11);
  });

  test("wrong creator / treasury / vault / mint / token program / escrow owner rejected", async () => {
    const v = await view(mint);
    const base = (await B.borrowIxs(v, { borrower: bob.address, collateral: 1_000_000_000n, termSecs: DAY })).ixs[1];
    const other = await makeMint({ supply: 1_000_000_000n });
    await attach(alice, other.mint, other.tp);
    const otherVault = await B.vaultPda(other.mint);
    const strangerEscrow = await giveTokens(creator.address, mint, tp, 0n); // not owned by the vault
    const swaps: [number, Address][] = [
      [8, bob.address], [7, bob.address], [4, otherVault], [3, other.mint], [9, B.TOKEN_PROGRAM], [2, strangerEscrow],
    ];
    for (const [i, addr] of swaps) {
      const bad = { ...base, accounts: base.accounts!.map((m, j) => (j === i ? { ...m, address: addr } : m)) } as Instruction;
      await fails([bob], withSigner([bad], bob));
    }
  });

  test("extend before expiry moves expiry and pays 2% again", async () => {
    const before = (await B.loadLoan(fetcher, mint, alice.address))!;
    warp(DAY);
    const t0 = bal(treasury.address);
    await ok([alice], withSigner(await B.extendIxs(await view(mint), { borrower: alice.address, termSecs: 10n * DAY }), alice));
    const after = (await B.loadLoan(fetcher, mint, alice.address))!;
    assert.ok(after.expiresAt > before.expiresAt);
    assert.equal(bal(treasury.address) - t0, (9n * SOL) / 200n);
  });

  test("repay after expiry still returns collateral and closes loan", async () => {
    warp(11n * DAY);
    const v = await view(mint);
    const aAta = await B.ata(alice.address, mint, tp);
    const tok0 = tokenBal(aAta);
    await fails([alice], withSigner(await B.extendIxs(v, { borrower: alice.address, termSecs: DAY }), alice), 15);
    await ok([alice], withSigner(await B.repayIxs(v, { borrower: alice.address }), alice));
    assert.equal(tokenBal(aAta) - tok0, 100_000_000_000n);
    assert.equal(await B.loadLoan(fetcher, mint, alice.address), null);
    assert.equal((await view(mint)).vault.debt, 0n);
  });

  test("repay before expiry works", async () => {
    const { ixs } = await B.borrowIxs(await view(mint), { borrower: alice.address, collateral: 50_000_000_000n, termSecs: DAY });
    await ok([alice], withSigner(ixs, alice));
    await ok([alice], withSigner(await B.repayIxs(await view(mint), { borrower: alice.address }), alice));
  });

  test("settle: fails before expiry, burns collateral after, floor rises", async () => {
    const { ixs } = await B.borrowIxs(await view(mint), { borrower: bob.address, collateral: 200_000_000_000n, termSecs: DAY });
    await ok([bob], withSigner(ixs, bob));
    const keeper = admin;
    await fails([keeper], withSigner(await B.settleIxs(await view(mint), { caller: keeper.address, borrower: bob.address }), keeper), 14);
    warp(DAY + 1n);
    const v0 = await view(mint);
    const s0 = supplyOf(mint);
    await ok([keeper], withSigner(await B.settleIxs(v0, { caller: keeper.address, borrower: bob.address }), keeper));
    const v1 = await view(mint);
    assert.equal(s0 - supplyOf(mint), 200_000_000_000n);
    assert.equal(v1.vault.debt, 0n);
    assert.ok(v1.floor.floor > v0.floor.floor);
    assert.equal(await B.loadLoan(fetcher, mint, bob.address), null);
  });

  test("pre-funded loan address can't block a borrower", async () => {
    const v = await view(mint);
    svm.airdrop(await B.loanPda(v.vaultAddress, bob.address), lamports(1n));
    const { ixs } = await B.borrowIxs(v, { borrower: bob.address, collateral: 10_000_000_000n, termSecs: DAY });
    await ok([bob], withSigner(ixs, bob));
    await ok([bob], withSigner(await B.repayIxs(await view(mint), { borrower: bob.address }), bob));
  });
});

describe("pause + cap", () => {
  test("pause blocks attach, deposit, borrow; redeem, repay, settle still work; cap enforced", async () => {
    const { mint, tp } = await makeMint({ supply: 1_000_000_000n });
    await attach(alice, mint, tp);
    await ok([bob], withSigner(await B.backIxs({ depositor: bob.address, mint, lamports: 10n * SOL }), bob));
    await giveTokens(alice.address, mint, tp, 500_000_000n);
    await giveTokens(bob.address, mint, tp, 500_000_000n);
    await ok([alice], withSigner((await B.borrowIxs(await view(mint), { borrower: alice.address, collateral: 100_000_000n, termSecs: DAY })).ixs, alice));
    await ok([bob], withSigner((await B.borrowIxs(await view(mint), { borrower: bob.address, collateral: 100_000_000n, termSecs: DAY })).ixs, bob));

    await ok([admin], withSigner([B.setConfigIx({ admin: admin.address, config, treasury: treasury.address, maxBacking: 0n, paused: true, launchAuthority: launcher.address })], admin));
    const m2 = await makeMint({ supply: 1_000_000n });
    await fails([alice], withSigner(await B.attachIxs({ payer: alice.address, mint: m2.mint, tokenProgram: m2.tp }), alice), 7);
    await fails([bob], withSigner(await B.backIxs({ depositor: bob.address, mint, lamports: SOL }), bob), 7);
    await fails([bob], withSigner((await B.borrowIxs(await view(mint), { borrower: creator.address, collateral: 1n, termSecs: DAY })).ixs, creator), 7);
    await ok([alice], withSigner((await B.redeemIxs(await view(mint), { holder: alice.address, amount: 10_000_000n })).ixs, alice));
    await ok([alice], withSigner(await B.repayIxs(await view(mint), { borrower: alice.address }), alice));
    warp(DAY + 1n);
    await ok([admin], withSigner(await B.settleIxs(await view(mint), { caller: admin.address, borrower: bob.address }), admin));

    await ok([admin], withSigner([B.setConfigIx({ admin: admin.address, config, treasury: treasury.address, maxBacking: 11n * SOL, paused: false, launchAuthority: launcher.address })], admin));
    await fails([bob], withSigner(await B.backIxs({ depositor: bob.address, mint, lamports: 2n * SOL }), bob), 8);
    await ok([admin], withSigner([B.setConfigIx({ admin: admin.address, config, treasury: treasury.address, maxBacking: 0n, paused: false, launchAuthority: launcher.address })], admin));
  });

  test("set_admin hands control to a new key", async () => {
    const squads = await generateKeyPairSigner();
    svm.airdrop(squads.address, lamports(SOL));
    await ok([admin], withSigner([B.setAdminIx({ admin: admin.address, config, newAdmin: squads.address })], admin));
    await fails([admin], withSigner([B.setConfigIx({ admin: admin.address, config, treasury: treasury.address, maxBacking: 0n, paused: true, launchAuthority: launcher.address })], admin), 16);
    await ok([squads], withSigner([B.setConfigIx({ admin: squads.address, config, treasury: treasury.address, maxBacking: 0n, paused: false, launchAuthority: launcher.address })], squads));
  });
});

describe("lending pools", () => {
  // Launchpad vault with a creator, 100 SOL backing, 1e12 supply. Alice holds tokens; Bob and Carol lend.
  let mint: Address, tp: Address, carol: KeyPairSigner, aliceAta: Address;
  const SUPPLY = 1_000_000_000_000n;
  const poolView = async () => B.loadPool(fetcher, await view(mint));
  const pos = async (who: Address) => B.loadPosition(fetcher, (await poolView()).pool, who);
  before(async () => {
    carol = await generateKeyPairSigner();
    svm.airdrop(carol.address, lamports(1_000n * SOL));
    ({ mint, tp } = await makeMint({ supply: SUPPLY }));
    await ok([alice], withSigner(await B.attachIxs({ payer: alice.address, mint, tokenProgram: tp, floorBps: 5000, launchpad: { launchAuthority: launcher.address, creator: creator.address } }), alice, launcher));
    await ok([bob], withSigner(await B.backIxs({ depositor: bob.address, mint, lamports: 100n * SOL }), bob));
    aliceAta = await giveTokens(alice.address, mint, tp, SUPPLY);
  });

  test("first deposit must be >= 0.01 SOL; deposit creates the pool and mints shares 1:1", async () => {
    const v = await view(mint);
    await fails([bob], withSigner(await B.poolDepositIxs(v, await poolView(), { lender: bob.address, lamports: 1_000_000n }), bob), 21);
    await ok([bob], withSigner(await B.poolDepositIxs(v, await poolView(), { lender: bob.address, lamports: 20n * SOL }), bob));
    const pv = await poolView();
    assert.equal(pv.state!.totalShares, 20n * SOL);
    assert.equal(pv.available, 20n * SOL);
    assert.equal((await pos(bob.address))!.shares, 20n * SOL);
  });

  test("pool borrow: same quote as a vault loan, 1% stays in the pool, floor and vault debt untouched", async () => {
    const v0 = await view(mint);
    const pv0 = await poolView();
    const collateral = SUPPLY / 10n; // floor value 10 SOL -> principal 9 SOL
    const { ixs, quote } = await B.poolBorrowIxs(v0, pv0, { borrower: alice.address, collateral, termSecs: 7n * DAY });
    assert.equal(quote.principal, 9n * SOL);
    const [t0, c0] = [bal(treasury.address), bal(creator.address)];
    await ok([alice], withSigner(ixs, alice));
    const v1 = await view(mint), pv1 = await poolView();
    assert.equal(bal(treasury.address) - t0, quote.toTreasury);
    assert.equal(bal(creator.address) - c0, quote.toCreator);
    assert.equal(quote.toPool, (9n * SOL) / 100n);
    assert.equal(pv1.state!.lent, 9n * SOL);
    assert.equal(pv1.state!.locked, collateral);
    assert.equal(pv1.value, pv0.value + quote.toPool, "pool value grows by the lenders' fee share");
    assert.equal(v1.vault.debt, 0n);
    assert.equal(v1.floor.backing, v0.floor.backing, "pool loans leave the floor alone");
    assert.equal(tokenBal(await B.ata(pv1.pool, mint, tp)), collateral);
    assert.ok(await B.loadPoolLoan(fetcher, mint, alice.address));
  });

  test("late lender gets shares at the higher value and can leave in full", async () => {
    const v = await view(mint);
    await ok([carol], withSigner(await B.poolDepositIxs(v, await poolView(), { lender: carol.address, lamports: 10n * SOL }), carol));
    const pv = await poolView();
    const carolShares = (await pos(carol.address))!.shares;
    assert.ok(carolShares < 10n * SOL, "each share is worth more than 1 lamport now");
    assert.ok(B.positionValue(pv, await pos(carol.address)) <= 10n * SOL);
    await fails([bob], withSigner(await B.poolWithdrawIxs(pv, { lender: bob.address, shares: 20n * SOL + 1n }), bob), 9);
    const c0 = bal(carol.address);
    await ok([carol], withSigner(await B.poolWithdrawIxs(pv, { lender: carol.address, shares: carolShares }), carol));
    assert.ok(bal(carol.address) > c0 + 10n * SOL - 10_000n, "carol gets her 10 SOL back (minus rounding)");
    assert.equal(await pos(carol.address), null);
  });

  test("a withdraw that needs lent-out SOL fails until the loan is repaid", async () => {
    const pv = await poolView();
    const bobShares = (await pos(bob.address))!.shares;
    await fails([bob], withSigner(await B.poolWithdrawIxs(pv, { lender: bob.address, shares: bobShares }), bob), 10);
  });

  test("40% collateral cap per pool", async () => {
    await giveTokens(bob.address, mint, tp, SUPPLY / 2n);
    const { ixs } = await B.poolBorrowIxs(await view(mint), await poolView(), { borrower: bob.address, collateral: (SUPPLY * 31n) / 100n, termSecs: DAY });
    await fails([bob], withSigner(ixs, bob), 20);
  });

  test("escrow must belong to the pool", async () => {
    const v = await view(mint), pv = await poolView();
    const wrong = B.poolBorrowIx({
      borrower: bob.address, borrowerToken: await B.ata(bob.address, mint, tp), escrow: await B.ata(v.vaultAddress, mint, tp),
      mint, vault: v.vaultAddress, pool: pv.pool, loan: await B.poolLoanPda(pv.pool, bob.address), config,
      treasury: treasury.address, creator: creator.address, tokenProgram: tp, collateral: 1_000_000n, termSecs: DAY,
    });
    await fails([bob], withSigner([wrong], bob), 2);
  });

  test("extend pays the 2% again, lenders' share into the pool", async () => {
    const pv0 = await poolView();
    const l0 = (await B.loadPoolLoan(fetcher, mint, alice.address))!;
    await ok([alice], withSigner(await B.poolExtendIxs(await view(mint), { borrower: alice.address, termSecs: 10n * DAY }), alice));
    const pv1 = await poolView();
    assert.equal(pv1.value - pv0.value, B.poolExtendFee(l0.principal, true).toPool);
    assert.ok((await B.loadPoolLoan(fetcher, mint, alice.address))!.expiresAt > l0.expiresAt);
  });

  test("repay returns SOL to the pool and collateral to the borrower; the lender exits with yield", async () => {
    const l = (await B.loadPoolLoan(fetcher, mint, alice.address))!;
    const before = tokenBal(aliceAta);
    await ok([alice], withSigner(await B.poolRepayIxs(await view(mint), { borrower: alice.address }), alice));
    assert.equal(tokenBal(aliceAta), before + l.collateral);
    const pv = await poolView();
    assert.equal(pv.state!.lent, 0n);
    assert.equal(pv.state!.locked, 0n);
    assert.equal(await B.loadPoolLoan(fetcher, mint, alice.address), null);
    const b0 = bal(bob.address);
    await ok([bob], withSigner(await B.poolWithdrawIxs(pv, { lender: bob.address, shares: (await pos(bob.address))!.shares }), bob));
    assert.ok(bal(bob.address) - b0 > 20n * SOL + (9n * SOL) / 100n, "bob earned the lenders' fee share on borrow and extend");
  });

  test("settle: not before expiry; after, collateral is redeemed at the floor for the pool, the floor rises, the pool is made whole", async () => {
    await ok([bob], withSigner(await B.poolDepositIxs(await view(mint), await poolView(), { lender: bob.address, lamports: 20n * SOL }), bob));
    const collateral = SUPPLY / 20n;
    const { ixs, quote } = await B.poolBorrowIxs(await view(mint), await poolView(), { borrower: alice.address, collateral, termSecs: DAY });
    await ok([alice], withSigner(ixs, alice));
    await fails([admin], withSigner(await B.poolSettleIxs(await view(mint), { caller: admin.address, borrower: alice.address }), admin), 14);
    warp(DAY + 1n);
    const v0 = await view(mint), pv0 = await poolView();
    const floorBefore = Number(v0.floor.backing) / Number(v0.floor.supply);
    const settler = await generateKeyPairSigner();
    svm.airdrop(settler.address, lamports(SOL));
    await ok([settler], withSigner(await B.poolSettleIxs(v0, { caller: settler.address, borrower: alice.address }), settler));
    const v1 = await view(mint), pv1 = await poolView();
    assert.equal(supplyOf(mint), v0.floor.supply - collateral, "collateral burned");
    assert.ok(Number(v1.floor.backing) / Number(v1.floor.supply) > floorBefore, "floor rose");
    assert.equal(pv1.state!.lent, 0n);
    assert.ok(pv1.value > pv0.value, "pool got back more than it lent (98% vs 90% of floor value)");
    assert.ok(pv1.available >= pv0.available + quote.principal);
    assert.equal(await B.loadPoolLoan(fetcher, mint, alice.address), null);
  });
});
