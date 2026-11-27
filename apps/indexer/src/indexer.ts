// Catch-up indexer for the floor program. Every run: fetch every program signature newer than the cursor,
// process them oldest first, then refresh the touched vaults and loans from chain and snapshot each floor.
// Webhooks only trigger a run, so late, repeated or missing webhook calls can't break ordering.
// Runtime-neutral (kit + fetch): runs in the Cloudflare Worker and in Node.
import bs58 from "bs58";
import { address, createSolanaRpc, signature, type Address } from "@solana/kit";
import * as B from "@bats/sdk";
import * as D from "@bats/db";
import { parseFloorIx, type RawIx } from "./parse.ts";

type Rpc = ReturnType<typeof createSolanaRpc>;
const PAGE = 1000;

/** Signatures newer than `until`, oldest first, capped at `max` per run (the rest come next run). */
async function newSignatures(rpc: Rpc, until: string | undefined, max: number) {
  const out: { signature: string; slot: bigint }[] = [];
  let before: string | undefined;
  for (;;) {
    const page = await rpc
      .getSignaturesForAddress(B.FLOOR_PROGRAM, {
        limit: PAGE, commitment: "confirmed",
        ...(until ? { until: signature(until) } : {}), ...(before ? { before: signature(before) } : {}),
      })
      .send();
    out.push(...page.map((p) => ({ signature: p.signature as string, slot: p.slot })));
    if (page.length < PAGE) break;
    before = page[page.length - 1].signature;
  }
  return out.reverse().slice(0, max);
}

interface JsonTx {
  slot: bigint; blockTime: bigint | null;
  meta: { err: unknown; loadedAddresses?: { writable: string[]; readonly: string[] }; innerInstructions?: { index: number; instructions: { programIdIndex: number; accounts: number[]; data: string }[] }[] } | null;
  transaction: { message: { accountKeys: string[]; instructions: { programIdIndex: number; accounts: number[]; data: string }[] } };
}

/** Every floor-program instruction in a transaction, top level and CPI, in execution order. */
export function floorInstructions(tx: JsonTx): RawIx[] {
  const keys = [
    ...tx.transaction.message.accountKeys,
    ...(tx.meta?.loadedAddresses?.writable ?? []), ...(tx.meta?.loadedAddresses?.readonly ?? []),
  ];
  const conv = (ix: { programIdIndex: number; accounts: number[]; data: string }): RawIx => ({
    programId: keys[ix.programIdIndex], accounts: ix.accounts.map((i) => keys[i]), data: bs58.decode(ix.data),
  });
  const inner = new Map((tx.meta?.innerInstructions ?? []).map((g) => [g.index, g.instructions]));
  const out: RawIx[] = [];
  tx.transaction.message.instructions.forEach((ix, i) => {
    out.push(conv(ix));
    for (const c of inner.get(i) ?? []) out.push(conv(c));
  });
  return out.filter((x) => x.programId === B.FLOOR_PROGRAM);
}

/** Name/symbol via the DAS getAsset method (Helius RPC). Empty on RPCs without DAS. */
async function tokenMetadata(rpcUrl: string, mint: string): Promise<{ name: string | null; symbol: string | null; image: string | null }> {
  try {
    const r = await fetch(rpcUrl, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getAsset", params: { id: mint } }),
    });
    const j = (await r.json()) as { result?: { content?: { metadata?: { name?: string; symbol?: string }; links?: { image?: string } } } };
    const c = j.result?.content;
    const image = c?.links?.image?.trim() || null;
    return { name: c?.metadata?.name?.trim() || null, symbol: c?.metadata?.symbol?.trim() || null, image: image && /^https:\/\//.test(image) ? image : null };
  } catch {
    return { name: null, symbol: null, image: null };
  }
}

export interface RunResult { transactions: number; events: number; vaults: number; more: boolean }

/** One catch-up pass (at most `max` transactions; the cursor keeps the rest for the next pass). */
export async function catchUp(rpcUrl: string, db: D.Db, max = 200): Promise<RunResult> {
  const rpc = createSolanaRpc(rpcUrl);
  const fetcher = B.rpcFetcher(rpc);
  const sigs = await newSignatures(rpc, (await D.getCursor(db))?.sig, max + 1);
  const more = sigs.length > max;
  const batch = sigs.slice(0, max);
  let events = 0;
  const touched = new Map<string, { slot: number; blockTime: number | null }>();
  const loansTouched = new Set<string>();

  const poolsTouched = new Map<string, number>();
  const mintOfPool = async (pool: string): Promise<string | null> => {
    const known = await D.poolMintByAddress(db, pool);
    if (known) return known;
    const [acc] = await fetcher([address(pool)]);
    return acc && acc.owner === B.FLOOR_PROGRAM && acc.data.length === B.POOL_LEN ? B.decodePool(acc.data).mint : null;
  };
  const mintOfVault = async (vault: string): Promise<string | null> => {
    const known = await D.vaultMintByAddress(db, vault);
    if (known) return known;
    const [acc] = await fetcher([address(vault)]);
    return acc && acc.owner === B.FLOOR_PROGRAM && acc.data.length === B.VAULT_LEN ? B.decodeVault(acc.data).mint : null;
  };

  for (const s of batch) {
    const tx = (await rpc
      .getTransaction(signature(s.signature), { encoding: "json", maxSupportedTransactionVersion: 1 as never, commitment: "confirmed" })
      .send()) as unknown as JsonTx | null;
    if (!tx) throw new Error(`transaction ${s.signature} not available yet`); // retried next pass; cursor not advanced
    const ok = !tx.meta?.err;
    const slot = Number(tx.slot), blockTime = tx.blockTime === null ? null : Number(tx.blockTime);
    let ixIndex = 0;
    for (const raw of floorInstructions(tx)) {
      const e = parseFloorIx(raw);
      if (!e) continue;
      const mint = e.mint ?? (e.vault ? await mintOfVault(e.vault) : e.pool ? await mintOfPool(e.pool) : null);
      await D.insertEvent(db, {
        sig: s.signature, ix: ixIndex++, slot, blockTime, kind: e.kind, mint,
        wallet: e.wallet, amount: e.amount?.toString() ?? null, termSecs: e.termSecs, ok,
      });
      events++;
      if (ok && mint) {
        touched.set(mint, { slot, blockTime });
        if (["borrow", "repay", "extend", "settle"].includes(e.kind) && e.wallet) loansTouched.add(`${mint} ${e.wallet}`);
        if (e.kind.startsWith("pool_") || e.kind === "lend" || e.kind === "unlend") poolsTouched.set(mint, slot);
        if (["pool_borrow", "pool_repay", "pool_extend", "pool_settle"].includes(e.kind) && e.wallet) loansTouched.add(`${mint} ${e.wallet} pool`);
      }
    }
    await D.setCursor(db, s.signature, slot);
  }

  for (const [mint, at] of touched) {
    const v = await B.loadVault(fetcher, mint as Address);
    if (!v) continue;
    const fpt = B.floorPerToken(v);
    await D.upsertVault(db, {
      mint, vault: v.vaultAddress, tokenProgram: v.vault.tokenProgram, creator: v.vault.creator, floorBps: v.vault.floorBps,
      backing: v.floor.backing.toString(), liquid: v.floor.liquid.toString(), debt: v.vault.debt.toString(),
      supply: v.floor.supply.toString(), decimals: v.mintInfo.decimals, floorPerToken: fpt,
      createdAt: Number(v.vault.createdAt), updatedSlot: at.slot,
    });
    const meta = await D.vaultMeta(db, mint);
    if (!meta?.symbol) {
      const m = await tokenMetadata(rpcUrl, mint);
      if (m.symbol || m.name) await D.setVaultMeta(db, mint, m.name, m.symbol, m.image ?? "");
    }
    await D.addFloorSnapshot(db, { mint, slot: at.slot, blockTime: at.blockTime, backing: v.floor.backing.toString(), supply: v.floor.supply.toString(), floorPerToken: fpt });
  }
  for (const key of loansTouched) {
    const [mint, borrower, kind] = key.split(" ");
    const isPool = kind === "pool";
    const lender = isPool ? await B.poolPda(mint as Address) : await B.vaultPda(mint as Address);
    const loan = isPool ? await B.loadPoolLoan(fetcher, mint as Address, borrower as Address) : await B.loadLoan(fetcher, mint as Address, borrower as Address);
    if (loan) await D.upsertLoan(db, { vault: lender, borrower, mint, collateral: loan.collateral.toString(), principal: loan.principal.toString(), expiresAt: Number(loan.expiresAt), kind: isPool ? "pool" : "vault" });
    else await D.deleteLoan(db, lender, borrower);
  }
  for (const [mint, slot] of poolsTouched) {
    const v = await B.loadVault(fetcher, mint as Address);
    if (!v) continue;
    const pv = await B.loadPool(fetcher, v);
    if (!pv.state) continue;
    await D.upsertPool(db, {
      mint, pool: pv.pool, totalShares: pv.state.totalShares.toString(), lent: pv.state.lent.toString(), locked: pv.state.locked.toString(),
      available: pv.available.toString(), value: pv.value.toString(), updatedSlot: slot,
    });
  }
  // Backfill names/symbols for a few older vaults per pass (bots resolve tickers with these).
  for (const { mint } of await D.vaultsMissingMeta(db)) {
    const m = await tokenMetadata(rpcUrl, mint);
    await D.setVaultMeta(db, mint, m.name ?? "", m.symbol, m.image ?? ""); // "" marks "looked up, none found"
  }
  return { transactions: batch.length, events, vaults: touched.size, more };
}

/**
 * Re-read every known vault from chain and snapshot any that changed. Catches SOL that reaches a vault outside the
 * program (private backing from a Privacy Rings balance, plain transfers), which catch-up can't see.
 * Two RPC calls per 100 vaults.
 */
export async function refreshVaults(rpcUrl: string, db: D.Db): Promise<{ checked: number; changed: number }> {
  const rpc = createSolanaRpc(rpcUrl);
  const fetcher = B.rpcFetcher(rpc);
  const rows = (await D.listVaults(db)) as { mint: string; vault: string; backing: string; supply: string; debt: string }[];
  if (!rows.length) return { checked: 0, changed: 0 };
  const [rentAcc] = await fetcher([B.RENT_SYSVAR]);
  const rent = B.decodeRent(rentAcc!.data);
  const slot = Number(await rpc.getSlot({ commitment: "confirmed" }).send());
  const now = Math.floor(Date.now() / 1000);
  let changed = 0;
  for (let i = 0; i < rows.length; i += 50) {
    const chunk = rows.slice(i, i + 50);
    const accs = await fetcher([...chunk.map((r) => address(r.vault)), ...chunk.map((r) => address(r.mint))]);
    for (let j = 0; j < chunk.length; j++) {
      const r = chunk[j], va = accs[j], ma = accs[chunk.length + j];
      if (!va || !ma || va.owner !== B.FLOOR_PROGRAM) continue;
      const vault = B.decodeVault(va.data);
      const mint = B.decodeMint(ma.data);
      const f = B.floorOf(va.lamports, vault.debt, mint.supply, rent);
      if (f.backing.toString() === r.backing && f.supply.toString() === r.supply && vault.debt.toString() === r.debt) continue;
      const fpt = (f.floor * 10 ** mint.decimals) / 1e9;
      await D.upsertVault(db, {
        mint: r.mint, vault: r.vault, tokenProgram: vault.tokenProgram, creator: vault.creator, floorBps: vault.floorBps,
        backing: f.backing.toString(), liquid: f.liquid.toString(), debt: vault.debt.toString(), supply: f.supply.toString(),
        decimals: mint.decimals, floorPerToken: fpt, createdAt: Number(vault.createdAt), updatedSlot: slot,
      });
      await D.addFloorSnapshot(db, { mint: r.mint, slot, blockTime: now, backing: f.backing.toString(), supply: f.supply.toString(), floorPerToken: fpt });
      changed++;
    }
  }
  return { checked: rows.length, changed };
}
