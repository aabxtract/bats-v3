// Launchpad on devnet: DBC config, launches, test buys and keeper fee routing.
//   wsl -d Ubuntu -- bash scripts/devnet.sh-like env: SOLANA_KEYPAIR, RPC_URL
//   node scripts/launchpad.ts config                      create the DBC config (once; prints DBC_CONFIG)
//   node scripts/launchpad.ts launch <name> <TICKER> <floorBps>
//   node scripts/launchpad.ts buy <mint> <sol>            buy on the curve
//   node scripts/launchpad.ts route <mint>                claim partner fees, floor share -> vault
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import BN from "bn.js";
import { NATIVE_MINT } from "@solana/spl-token";
import { Connection, Keypair, PublicKey, VersionedTransaction, type Transaction } from "@solana/web3.js";
import { deriveDbcPoolAddress } from "@meteora-ag/dynamic-bonding-curve-sdk";
import * as L from "@bats/launch";

function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing required env var: ${name}`);
  return v;
}
const conn = new Connection(requireEnv("RPC_URL"), "confirmed");
const me = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(requireEnv("SOLANA_KEYPAIR").replace(/^~/, homedir()), "utf8"))));
// Public addresses only (no keys) — safe to commit.
const STATE = new URL("./devnet-launchpad.json", import.meta.url);
const state: { config?: string; launches: Record<string, { pool: string; floorBps: number; symbol: string }> } =
  existsSync(STATE) ? JSON.parse(readFileSync(STATE, "utf8")) : { launches: {} };
const save = () => writeFileSync(STATE, JSON.stringify(state, null, 2) + "\n");
const cluster = conn.rpcEndpoint.includes("devnet") ? "?cluster=devnet" : "";

async function sendLegacy(tx: Transaction, ...signers: Keypair[]) {
  const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash("confirmed");
  tx.recentBlockhash = blockhash;
  tx.feePayer = me.publicKey;
  tx.sign(me, ...signers);
  const sig = await conn.sendRawTransaction(tx.serialize());
  await conn.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, "confirmed");
  console.log(`ok  https://solscan.io/tx/${sig}${cluster}`);
  return sig;
}
async function sendV0(tx: VersionedTransaction, lastValidBlockHeight: number) {
  tx.sign([me]);
  const sig = await conn.sendRawTransaction(tx.serialize());
  const res = await conn.confirmTransaction({ signature: sig, blockhash: tx.message.recentBlockhash, lastValidBlockHeight }, "confirmed");
  if (res.value.err) throw new Error(`tx failed: ${JSON.stringify(res.value.err)}`);
  console.log(`ok  https://solscan.io/tx/${sig}${cluster}`);
  return sig;
}

const [cmd, ...a] = process.argv.slice(2);
const dbc = L.dbcClient(conn);
// Exit on any error: an open Connection otherwise keeps the process alive.
process.on("unhandledRejection", (e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });

if (cmd === "config") {
  if (state.config) throw new Error(`config already exists: ${state.config}`);
  const config = Keypair.generate(); // only needed to sign creation; the address is all we keep
  const tx = await dbc.partner.createConfig({
    ...L.buildConfigParams(),
    config: config.publicKey, feeClaimer: me.publicKey, leftoverReceiver: me.publicKey, payer: me.publicKey, quoteMint: NATIVE_MINT,
  } as any);
  await sendLegacy(tx, config);
  state.config = config.publicKey.toBase58();
  save();
  console.log(`DBC_CONFIG=${state.config}`);
} else if (cmd === "launch") {
  if (!state.config) throw new Error("run `config` first");
  const mint = Keypair.generate();
  const { tx, lastValidBlockHeight, pool } = await L.buildLaunchTransaction({
    connection: conn, config: new PublicKey(state.config), creator: me.publicKey, mint,
    launchAuthority: Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(requireEnv("LAUNCH_AUTHORITY_KEYPAIR").replace(/^~/, homedir()), "utf8")))),
    name: a[0], symbol: a[1].toUpperCase(), uri: "", floorBps: Number(a[2]),
  });
  console.log(`launch tx ${tx.serialize().length} bytes`);
  await sendV0(tx, lastValidBlockHeight);
  state.launches[mint.publicKey.toBase58()] = { pool: pool.toBase58(), floorBps: Number(a[2]), symbol: a[1].toUpperCase() };
  save();
  console.log(`mint ${mint.publicKey.toBase58()}\npool ${pool.toBase58()}`);
} else if (cmd === "buy") {
  const mint = new PublicKey(a[0]);
  const pool = deriveDbcPoolAddress(NATIVE_MINT, mint, new PublicKey(state.config!));
  const tx = await dbc.pool.swap({
    owner: me.publicKey, pool, amountIn: new BN(Math.round(Number(a[1]) * 1e9)), minimumAmountOut: new BN(0),
    swapBaseForQuote: false, referralTokenAccount: null,
  });
  await sendLegacy(tx);
} else if (cmd === "route") {
  const mint = new PublicKey(a[0]);
  const l = state.launches[a[0]];
  if (!l) throw new Error("not a launch from this script");
  const r = await L.buildFeeRouteTransaction(conn, me.publicKey, new PublicKey(l.pool), mint, l.floorBps);
  if (!r) { console.log("no fees to claim"); } else {
    console.log(`fees ${Number(r.fee) / 1e9} SOL -> floor ${Number(r.toFloor) / 1e9}, creator (held) ${Number(r.toCreator) / 1e9}`);
    await sendV0(r.tx, r.lastValidBlockHeight);
  }
} else {
  console.log(readFileSync(new URL(import.meta.url), "utf8").split("\n").slice(0, 7).join("\n"));
}
process.exit(0);
