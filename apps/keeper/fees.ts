// Keeper job: launchpad fee routing. Every 15 minutes, for each launchpad vault (floor_bps > 0):
// claim the DBC pool's partner fees and deposit the floor share into the vault in the same transaction.
// The vault records its creator at launch (signed by the launch authority). The creator's share stays with the fee router and is appended to the ledger (ledger.jsonl) until claimed.
//   RPC_URL=... KEEPER_KEY=<base58 secret> DBC_CONFIG=<config> node apps/keeper/fees.ts [--once]
import { appendFileSync } from "node:fs";
import bs58 from "bs58";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { NATIVE_MINT } from "@solana/spl-token";
import { deriveDbcPoolAddress } from "@meteora-ag/dynamic-bonding-curve-sdk";
import { createSolanaRpc, getBase64Encoder } from "@solana/kit";
import * as B from "@bats/sdk";
import * as L from "@bats/launch";

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required env var: ${name}`);
  return value;
}

const RPC_URL = requireEnv("RPC_URL");
const conn = new Connection(RPC_URL, "confirmed");
const rpc = createSolanaRpc(RPC_URL);
const config = new PublicKey(requireEnv("DBC_CONFIG"));
const LEDGER = new URL("./ledger.jsonl", import.meta.url);
const b64 = getBase64Encoder();

function ledger(entry: Record<string, unknown>) {
  const line = JSON.stringify({ at: new Date().toISOString(), ...entry }, (_, v) => (typeof v === "bigint" ? v.toString() : v));
  appendFileSync(LEDGER, line + "\n");
  console.log(line);
}

async function runOnce() {
  const keeper = Keypair.fromSecretKey(bs58.decode(requireEnv("KEEPER_KEY")));
  const vaults = await rpc
    .getProgramAccounts(B.FLOOR_PROGRAM, { encoding: "base64", filters: [{ dataSize: BigInt(B.VAULT_LEN) }] })
    .send();
  const launchpad = vaults.map((v) => B.decodeVault(b64.encode(v.account.data[0]) as Uint8Array)).filter((v) => v.floorBps > 0);
  for (const v of launchpad) {
    const mint = new PublicKey(v.mint);
    const pool = deriveDbcPoolAddress(NATIVE_MINT, mint, config);
    try {
      if (!(await conn.getAccountInfo(pool))) continue; // not launched through this config
      const r = await L.buildFeeRouteTransaction(conn, keeper.publicKey, pool, mint, v.floorBps);
      if (!r) continue;
      r.tx.sign([keeper]);
      const sig = await conn.sendRawTransaction(r.tx.serialize());
      const res = await conn.confirmTransaction({ signature: sig, blockhash: r.tx.message.recentBlockhash, lastValidBlockHeight: r.lastValidBlockHeight }, "confirmed");
      if (res.value.err) throw new Error(JSON.stringify(res.value.err));
      ledger({ job: "route", mint: v.mint, pool: pool.toBase58(), fee: r.fee, toFloor: r.toFloor, creatorHeld: r.toCreator, creator: v.creator, sig });
    } catch (e) {
      // CapExceeded (0x8): the vault hit max_backing. Fees stay unclaimed in the pool until the cap is raised.
      console.error(`route failed for ${v.mint}:`, (e as Error).message);
    }
  }
}

await runOnce();
if (!process.argv.includes("--once")) setInterval(() => runOnce().catch(console.error), 15 * 60 * 1000);

