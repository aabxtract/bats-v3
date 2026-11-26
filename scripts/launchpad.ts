// Launchpad on devnet: DBC config, launches, test buys and keeper fee routing.
//   wsl -d Ubuntu -- bash scripts/devnet.sh-like env: SOLANA_KEYPAIR, RPC_URL
//   node scripts/launchpad.ts config                      create the DBC config (once; prints DBC_CONFIG)
//   node scripts/launchpad.ts launch <name> <TICKER> <floorBps>
//   node scripts/launchpad.ts buy <mint> <sol>            buy on the curve
//   node scripts/launchpad.ts route <mint>                claim partner fees, floor share -> vault
//   node scripts/launchpad.ts config-sim                  tiny test curve (graduates at ~0.22 SOL raised)
//   node scripts/launchpad.ts launch <name> <TICKER> <floorBps> --sim
//   node scripts/launchpad.ts fill <mint> <sol>           buy up to <sol>, partial fill (completes a curve)
//   node scripts/launchpad.ts damm-swap <mint> <sol|tokens> [--sell]   trade after graduation
//   node scripts/launchpad.ts migrate <mint>              migrate a completed curve to DAMM v2
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import BN from "bn.js";
import { NATIVE_MINT, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { CpAmm } from "@meteora-ag/cp-amm-sdk";
import { Connection, Keypair, PublicKey, VersionedTransaction, type Transaction } from "@solana/web3.js";
import { DAMM_V2_MIGRATION_FEE_ADDRESS, MigrationFeeOption, SwapMode, deriveDbcPoolAddress } from "@meteora-ag/dynamic-bonding-curve-sdk";
import * as L from "@bats/launch";
import { assertCluster } from "./cluster.ts";

function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing required env var: ${name}`);
  return v;
}
const conn = new Connection(requireEnv("RPC_URL"), "confirmed");
const me = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(requireEnv("SOLANA_KEYPAIR").replace(/^~/, homedir()), "utf8"))));
// Public addresses only (no keys) — safe to commit.
// One state file per network, chosen once the RPC is identified (see NETWORK below).
let STATE = new URL("./devnet-launchpad.json", import.meta.url);
const state: { config?: string; simConfig?: string; launches: Record<string, { pool: string; floorBps: number; symbol: string; config?: string }> } =
  existsSync(STATE) ? JSON.parse(readFileSync(STATE, "utf8")) : { launches: {} };
const save = () => writeFileSync(STATE, JSON.stringify(state, null, 2) + "\n");
const cluster = conn.rpcEndpoint.includes("devnet") ? "?cluster=devnet" : "";

async function sendLegacy(tx: Transaction, ...signers: Keypair[]) {
  const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash("confirmed");
  tx.recentBlockhash = blockhash;
  tx.feePayer = me.publicKey;
  tx.sign(me, ...signers);
  const sig = await conn.sendRawTransaction(tx.serialize());
  const res = await conn.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, "confirmed");
  if (res.value.err) throw new Error(`tx ${sig} failed: ${JSON.stringify(res.value.err)}`);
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

const [cmd, ...a] = process.argv.slice(2).filter((x) => x !== "--mainnet");
const NETWORK = await assertCluster(conn.rpcEndpoint);
if (NETWORK === "mainnet") {
  STATE = new URL("./mainnet-launchpad.json", import.meta.url);
  Object.assign(state, existsSync(STATE) ? JSON.parse(readFileSync(STATE, "utf8")) : { config: undefined, simConfig: undefined, launches: {} });
  if (a[0] && cmd === "config-sim") throw new Error("no test curves on mainnet");
}
const dbc = L.dbcClient(conn);
// Exit on any error: an open Connection otherwise keeps the process alive.
process.on("unhandledRejection", (e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });

const configOf = (mint: string) => new PublicKey(state.launches[mint]?.config ?? state.config!);

if (cmd === "config" || cmd === "config-sim") {
  const sim = cmd === "config-sim";
  if (sim ? state.simConfig : state.config) throw new Error(`config already exists`);
  const config = Keypair.generate(); // only needed to sign creation; the address is all we keep
  const tx = await dbc.partner.createConfig({
    ...L.buildConfigParams(sim ? { initialMarketCap: 0.2, migrationMarketCap: 0.6, tradingFeeBps: 100 } : L.DEFAULT_CONFIG),
    config: config.publicKey, feeClaimer: me.publicKey, leftoverReceiver: me.publicKey, payer: me.publicKey, quoteMint: NATIVE_MINT,
  } as any);
  await sendLegacy(tx, config);
  if (sim) state.simConfig = config.publicKey.toBase58(); else state.config = config.publicKey.toBase58();
  save();
  console.log(`${sim ? "SIM " : ""}DBC_CONFIG=${config.publicKey.toBase58()}`);
} else if (cmd === "launch") {
  const config = a.includes("--sim") ? state.simConfig : state.config;
  if (!config) throw new Error("run `config` (or `config-sim`) first");
  const mint = Keypair.generate();
  const { tx, lastValidBlockHeight, pool } = await L.buildLaunchTransaction({
    connection: conn, config: new PublicKey(config), creator: me.publicKey, mint,
    launchAuthority: Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(requireEnv("LAUNCH_AUTHORITY_KEYPAIR").replace(/^~/, homedir()), "utf8")))),
    name: a[0], symbol: a[1].toUpperCase(), uri: "", floorBps: Number(a[2]),
  });
  console.log(`launch tx ${tx.serialize().length} bytes`);
  await sendV0(tx, lastValidBlockHeight);
  state.launches[mint.publicKey.toBase58()] = { pool: pool.toBase58(), floorBps: Number(a[2]), symbol: a[1].toUpperCase(), config };
  save();
  console.log(`mint ${mint.publicKey.toBase58()}\npool ${pool.toBase58()}`);
} else if (cmd === "buy") {
  const mint = new PublicKey(a[0]);
  const pool = deriveDbcPoolAddress(NATIVE_MINT, mint, configOf(a[0]));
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
} else if (cmd === "fill") {
  // Buy up to <sol>, partially filled: completes a curve without overshooting it.
  const pool = deriveDbcPoolAddress(NATIVE_MINT, new PublicKey(a[0]), configOf(a[0]));
  const tx = await dbc.pool.swap2({
    owner: me.publicKey, pool, swapBaseForQuote: false, referralTokenAccount: null,
    swapMode: SwapMode.PartialFill, amountIn: new BN(Math.round(Number(a[1]) * 1e9)), minimumAmountOut: new BN(0),
  });
  await sendLegacy(tx);
} else if (cmd === "damm-swap") {
  // After graduation: trade on the DAMM v2 pool (buy with <sol>, or sell <tokens> with --sell) to generate LP fees.
  const mint = new PublicKey(a[0]);
  const [pos] = await L.keeperPositions(conn, me.publicKey, mint);
  if (!pos) throw new Error("no DAMM v2 position for this mint (not graduated, or not the partner)");
  const p = pos.pool;
  const sell = a.includes("--sell");
  const amm = new CpAmm(conn);
  const tx = await amm.swap({
    payer: me.publicKey, pool: pos.poolAddress, inputTokenMint: sell ? mint : NATIVE_MINT, outputTokenMint: sell ? NATIVE_MINT : mint,
    amountIn: new BN(Math.round(Number(a[1]) * (sell ? 1e6 : 1e9))), minimumAmountOut: new BN(0),
    tokenAMint: p.tokenAMint, tokenBMint: p.tokenBMint, tokenAVault: p.tokenAVault, tokenBVault: p.tokenBVault,
    tokenAProgram: TOKEN_PROGRAM_ID, tokenBProgram: TOKEN_PROGRAM_ID, referralTokenAccount: null, poolState: p,
  });
  await sendLegacy(tx);
} else if (cmd === "migrate") {
  const pool = deriveDbcPoolAddress(NATIVE_MINT, new PublicKey(a[0]), configOf(a[0]));
  const m = await dbc.migration.migrateToDammV2({ payer: me.publicKey, pool, dammConfig: DAMM_V2_MIGRATION_FEE_ADDRESS[MigrationFeeOption.FixedBps100] });
  await sendLegacy(m.transaction, m.firstPositionNftKeypair, m.secondPositionNftKeypair);
  console.log(`migrated: ${await L.isGraduated(conn, pool)}`);
} else {
  console.log(readFileSync(new URL(import.meta.url), "utf8").split("\n").slice(0, 7).join("\n"));
}
process.exit(0);
