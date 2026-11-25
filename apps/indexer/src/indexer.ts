// Catch-up indexer for the floor program. Every run: fetch every program signature newer than the cursor,
// process them oldest first, then refresh the touched vaults and loans from chain and snapshot each floor.
// Webhooks only trigger a run, so late, repeated or missing webhook calls can't break ordering.
import bs58 from "bs58";
import { Connection, PublicKey, type ConfirmedSignatureInfo, type VersionedTransactionResponse } from "@solana/web3.js";
import { address, createSolanaRpc, type Address } from "@solana/kit";
import * as B from "@bats/sdk";
import * as D from "@bats/db";
import { parseFloorIx, type RawIx } from "./parse.ts";

const PAGE = 1000;

/** Signatures newer than `until`, oldest first. */
async function newSignatures(conn: Connection, until: string | undefined): Promise<ConfirmedSignatureInfo[]> {
  const out: ConfirmedSignatureInfo[] = [];
  let before: string | undefined;
  for (;;) {
    const page = await conn.getSignaturesForAddress(new PublicKey(B.FLOOR_PROGRAM), { until, before, limit: PAGE }, "confirmed");
    out.push(...page);
    if (page.length < PAGE) break;
    before = page[page.length - 1].signature;
  }
  return out.reverse();
}

/** Every floor-program instruction in a transaction, top level and CPI, in execution order. */
export function floorInstructions(tx: VersionedTransactionResponse): RawIx[] {
  const keys = tx.transaction.message.getAccountKeys({ accountKeysFromLookups: tx.meta?.loadedAddresses ?? undefined });
  const k = (i: number) => keys.get(i)!.toBase58();
  const out: RawIx[] = [];
  const inner = new Map((tx.meta?.innerInstructions ?? []).map((g) => [g.index, g.instructions]));
  tx.transaction.message.compiledInstructions.forEach((ix, i) => {
    out.push({ programId: k(ix.programIdIndex), accounts: ix.accountKeyIndexes.map(k), data: ix.data });
    for (const c of inner.get(i) ?? []) out.push({ programId: k(c.programIdIndex), accounts: c.accounts.map(k), data: bs58.decode(c.data) });
  });
  return out.filter((x) => x.programId === B.FLOOR_PROGRAM);
}

export interface RunResult { transactions: number; events: number; vaults: number }

let running: Promise<RunResult> | null = null;
/** One catch-up pass. Concurrent callers share the pass in flight. */
export function catchUp(conn: Connection, db: D.Db): Promise<RunResult> {
  running ??= doCatchUp(conn, db).finally(() => { running = null; });
  return running;
}

async function doCatchUp(conn: Connection, db: D.Db): Promise<RunResult> {
  const fetcher = B.rpcFetcher(createSolanaRpc(conn.rpcEndpoint));
  const sigs = await newSignatures(conn, D.getCursor(db)?.sig);
  let events = 0;
  const touched = new Map<string, { slot: number; blockTime: number | null }>(); // mint -> last tx
  const loansTouched = new Map<string, string>(); // `${mint} ${borrower}`

  const mintOfVault = async (vault: string): Promise<string | null> => {
    const known = D.vaultMintByAddress(db, vault);
    if (known) return known;
    const [acc] = await fetcher([address(vault)]);
    return acc && acc.owner === B.FLOOR_PROGRAM && acc.data.length === B.VAULT_LEN ? B.decodeVault(acc.data).mint : null;
  };

  for (const s of sigs) {
    const tx = await conn.getTransaction(s.signature, { maxSupportedTransactionVersion: 0, commitment: "confirmed" });
    if (!tx) throw new Error(`transaction ${s.signature} not available yet`); // retry next run; cursor not advanced
    const ok = !tx.meta?.err;
    let ixIndex = 0;
    for (const raw of floorInstructions(tx)) {
      const e = parseFloorIx(raw);
      if (!e) continue;
      const mint = e.mint ?? (e.vault ? await mintOfVault(e.vault) : null);
      D.insertEvent(db, {
        sig: s.signature, ix: ixIndex++, slot: tx.slot, blockTime: tx.blockTime ?? null, kind: e.kind, mint,
        wallet: e.wallet, amount: e.amount?.toString() ?? null, termSecs: e.termSecs, ok,
      });
      events++;
      if (ok && mint) {
        touched.set(mint, { slot: tx.slot, blockTime: tx.blockTime ?? null });
        if (["borrow", "repay", "extend", "settle"].includes(e.kind) && e.wallet) loansTouched.set(`${mint} ${e.wallet}`, mint);
      }
    }
    D.setCursor(db, s.signature, tx.slot);
  }

  // Refresh state from chain for everything touched.
  for (const [mint, at] of touched) {
    const v = await B.loadVault(fetcher, mint as Address);
    if (!v) continue;
    D.upsertVault(db, {
      mint, vault: v.vaultAddress, tokenProgram: v.vault.tokenProgram, creator: v.vault.creator, floorBps: v.vault.floorBps,
      backing: v.floor.backing.toString(), liquid: v.floor.liquid.toString(), debt: v.vault.debt.toString(),
      supply: v.floor.supply.toString(), decimals: v.mintInfo.decimals, floorPerToken: B.floorPerToken(v),
      createdAt: Number(v.vault.createdAt), updatedSlot: at.slot,
    });
    D.addFloorSnapshot(db, { mint, slot: at.slot, blockTime: at.blockTime, backing: v.floor.backing.toString(), supply: v.floor.supply.toString(), floorPerToken: B.floorPerToken(v) });
  }
  for (const key of loansTouched.keys()) {
    const [mint, borrower] = key.split(" ");
    const vault = await B.vaultPda(mint as Address);
    const loan = await B.loadLoan(fetcher, mint as Address, borrower as Address);
    if (loan) D.upsertLoan(db, { vault, borrower, mint, collateral: loan.collateral.toString(), principal: loan.principal.toString(), expiresAt: Number(loan.expiresAt) });
    else D.deleteLoan(db, vault, borrower);
  }
  return { transactions: sigs.length, events, vaults: touched.size };
}
