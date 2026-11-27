// The keeper's jobs. Each is safe to re-run: it reads chain state, acts, and writes every action to the ledger.
import { NATIVE_MINT } from "@solana/spl-token";
import { PublicKey, SystemProgram, Transaction, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import { deriveDbcPoolAddress } from "@meteora-ag/dynamic-bonding-curve-sdk";
import { getBase64Encoder, type Address } from "@solana/kit";
import * as B from "@bats/sdk";
import * as D from "@bats/db";
import * as L from "@bats/launch";
import bs58 from "bs58";
import { confirm, sendLegacy, sendV0, why, type Ctx } from "./ctx.ts";

const b64 = getBase64Encoder();

async function programAccounts(c: Ctx, len: number) {
  const r = await c.rpc.getProgramAccounts(B.FLOOR_PROGRAM, { encoding: "base64", filters: [{ dataSize: BigInt(len) }] }).send();
  return r.map((a) => ({ address: a.pubkey, data: b64.encode(a.account.data[0]) as Uint8Array }));
}

// ---------- settle: expired, unpaid loans ----------
// Vault loans: collateral burned, debt written off. Pool loans: collateral redeemed at the floor for the pool.
// Both raise the floor. Vault and pool loans share a size; the first byte tells them apart (3 vs 6).
export async function settleJob(c: Ctx) {
  const now = BigInt(Math.floor(Date.now() / 1000));
  const all = await programAccounts(c, B.LOAN_LEN);
  const loans = [
    ...all.filter((a) => a.data[0] === 3).map((a) => ({ pool: false, ...B.decodeLoan(a.data) })),
    ...all.filter((a) => a.data[0] === 6).map((a) => ({ pool: true, ...B.decodePoolLoan(a.data) })),
  ].filter((l) => l.expiresAt < now - 30n);
  for (const loan of loans) {
    try {
      // For pool loans the record's `vault` field holds the pool; its mint leads back to the vault.
      const [acc] = await c.fetcher([loan.vault]);
      const mint = loan.pool ? B.decodePool(acc!.data).mint : B.decodeVault(acc!.data).mint;
      const view = await B.loadVault(c.fetcher, mint);
      if (!view) continue;
      const caller = c.keeper.publicKey.toBase58() as Address;
      const ixs = loan.pool
        ? await B.poolSettleIxs(view, { caller, borrower: loan.borrower })
        : await B.settleIxs(view, { caller, borrower: loan.borrower });
      const { blockhash, lastValidBlockHeight } = await c.conn.getLatestBlockhash("confirmed");
      const msg = new TransactionMessage({ payerKey: c.keeper.publicKey, recentBlockhash: blockhash, instructions: ixs.map(L.toLegacy) }).compileToV0Message();
      const sig = await sendV0(c, new VersionedTransaction(msg), lastValidBlockHeight);
      await D.addLedger(c.db, {
        job: "settle", mint: view.mint, creator: view.vault.creator, paid: loan.principal, burned: loan.collateral, sig,
        note: `${loan.pool ? "pool loan" : "loan"} · borrower ${loan.borrower}`,
      });
      c.log(`settled ${loan.pool ? "pool " : ""}loan ${loan.borrower} on ${view.mint}: burned ${loan.collateral}`);
    } catch (e) {
      c.log(`settle failed for ${loan.borrower} on ${loan.vault}: ${why(e)}`);
    }
  }
  return loans.length;
}

// ---------- route: launchpad fees into floors ----------
export async function routeJob(c: Ctx) {
  const vaults = (await programAccounts(c, B.VAULT_LEN)).map((a) => B.decodeVault(a.data)).filter((v) => v.floorBps > 0);
  let routed = 0;
  for (const v of vaults) {
    const mint = new PublicKey(v.mint);
    try {
      const pools = c.dbcConfigs.map((cfg) => deriveDbcPoolAddress(NATIVE_MINT, mint, cfg));
      const found = await c.conn.getMultipleAccountsInfo(pools);
      const pool = pools.find((_, i) => found[i]);
      if (!pool) continue; // not launched through one of our configs
      if (await L.isGraduated(c.conn, pool)) {
        routed += await routeGraduated(c, v, mint);
        continue;
      }
      const r = await L.buildFeeRouteTransaction(c.conn, c.keeper.publicKey, pool, mint, v.floorBps);
      if (!r) continue;
      const sig = await sendV0(c, r.tx, r.lastValidBlockHeight);
      await D.addLedger(c.db, { job: "route", mint: v.mint, creator: v.creator, fee: r.fee, toFloor: r.toFloor, creatorHeld: r.toCreator, sig });
      c.log(`routed ${v.mint}: fee ${r.fee}, floor +${r.toFloor}, creator held ${r.toCreator}`);
      routed++;
    } catch (e) {
      // CapExceeded: vault at max_backing; fees stay in the pool until the cap is raised.
      c.log(`route failed for ${v.mint}: ${why(e)}`);
    }
  }
  return routed;
}

async function routeGraduated(c: Ctx, v: B.VaultState, mint: PublicKey) {
  let n = 0;
  for (const claim of await L.buildGraduatedClaims(c.conn, c.keeper.publicKey, mint)) {
    const claimSig = await sendLegacy(c, claim);
    const got = await L.claimedAmounts(c.conn, claimSig, c.keeper.publicKey, mint);
    const fwd = await L.buildGraduatedForward(c.conn, c.keeper.publicKey, mint, v.floorBps, got.sol, got.tokens);
    if (!fwd) continue;
    // The keeper holds the claimed fees only between these two transactions; both signatures are recorded.
    const sig = await sendV0(c, fwd.tx, fwd.lastValidBlockHeight);
    await D.addLedger(c.db, {
      job: "route_graduated", mint: v.mint, creator: v.creator, fee: got.sol, toFloor: fwd.toFloor, creatorHeld: fwd.toCreator,
      burned: fwd.burned, sig, note: `claim ${claimSig}`,
    });
    c.log(`routed graduated ${v.mint}: SOL ${got.sol} (floor +${fwd.toFloor}), burned ${fwd.burned} tokens`);
    n++;
  }
  return n;
}

// ---------- payouts: creator share held by the fee router -> creator wallet ----------
export async function payoutJob(c: Ctx, minLamports: bigint, reserveLamports: bigint) {
  let paid = 0;
  // Creators who chose private payouts are paid by the private-payouts job (needs the privacy SDK; runs in Node).
  const privateSet = await D.privateCreators(c.db);
  for (const { creator, owed } of await D.creatorBalances(c.db)) {
    if (owed < minLamports || privateSet.has(creator)) continue;
    const balance = BigInt(await c.conn.getBalance(c.keeper.publicKey, "confirmed"));
    if (balance - owed < reserveLamports) {
      c.log(`payout skipped for ${creator}: keeper balance ${balance} too low to pay ${owed} and keep ${reserveLamports}`);
      continue;
    }
    try {
      // Sign -> record under that signature -> send, so a failed DB write can never cause a second payment.
      const tx = new Transaction().add(SystemProgram.transfer({ fromPubkey: c.keeper.publicKey, toPubkey: new PublicKey(creator), lamports: owed }));
      const { blockhash, lastValidBlockHeight } = await c.conn.getLatestBlockhash("confirmed");
      tx.recentBlockhash = blockhash;
      tx.feePayer = c.keeper.publicKey;
      tx.sign(c.keeper);
      const sig = bs58.encode(tx.signature!);
      await D.addLedger(c.db, { job: "payout", creator, paid: owed, sig });
      try {
        await c.conn.sendRawTransaction(tx.serialize());
        await confirm(c, sig, lastValidBlockHeight);
      } catch (e) {
        await c.db.run("DELETE FROM ledger WHERE sig = ?", sig); // not paid: still owed
        throw e;
      }
      c.log(`paid ${creator} ${owed} lamports`);
      paid++;
    } catch (e) {
      c.log(`payout failed for ${creator}: ${why(e)}`);
    }
  }
  return paid;
}
