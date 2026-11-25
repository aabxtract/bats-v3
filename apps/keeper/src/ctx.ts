// Shared keeper context: env, connections, keeper key, DB, and send helpers.
import bs58 from "bs58";
import { Connection, Keypair, PublicKey, type Transaction, type VersionedTransaction } from "@solana/web3.js";
import { createSolanaRpc } from "@solana/kit";
import * as B from "@bats/sdk";
import * as D from "@bats/db";

export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required env var: ${name}`);
  return value;
}

export interface Ctx {
  conn: Connection;
  rpc: ReturnType<typeof createSolanaRpc>;
  fetcher: B.Fetcher;
  keeper: Keypair;
  db: D.Db;
  /** DBC_CONFIG may list several configs, comma-separated (e.g. the launchpad + a test curve). */
  dbcConfigs: PublicKey[];
  log: (msg: string) => void;
}

export function makeCtx(): Ctx {
  const url = requireEnv("RPC_URL");
  const rpc = createSolanaRpc(url);
  return {
    conn: new Connection(url, "confirmed"),
    rpc,
    fetcher: B.rpcFetcher(rpc),
    keeper: Keypair.fromSecretKey(bs58.decode(requireEnv("KEEPER_KEY"))),
    db: D.openDb(requireEnv("DB_PATH")),
    dbcConfigs: requireEnv("DBC_CONFIG").split(",").map((s) => new PublicKey(s.trim())),
    log: (m) => console.log(`${new Date().toISOString()} ${m}`),
  };
}

/** Sign with the keeper, send, confirm; throws with the program error name on failure. */
export async function sendV0(c: Ctx, tx: VersionedTransaction, lastValidBlockHeight: number): Promise<string> {
  tx.sign([c.keeper]);
  const sig = await c.conn.sendRawTransaction(tx.serialize());
  const r = await c.conn.confirmTransaction({ signature: sig, blockhash: tx.message.recentBlockhash, lastValidBlockHeight }, "confirmed");
  if (r.value.err) throw new Error(`${sig} failed: ${JSON.stringify(r.value.err)}`);
  return sig;
}
export async function sendLegacy(c: Ctx, tx: Transaction): Promise<string> {
  const { blockhash, lastValidBlockHeight } = await c.conn.getLatestBlockhash("confirmed");
  tx.recentBlockhash = blockhash;
  tx.feePayer = c.keeper.publicKey;
  tx.sign(c.keeper);
  const sig = await c.conn.sendRawTransaction(tx.serialize());
  const r = await c.conn.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, "confirmed");
  if (r.value.err) throw new Error(`${sig} failed: ${JSON.stringify(r.value.err)}`);
  return sig;
}

/** Readable program error from a send failure. */
export function why(e: unknown): string {
  const m = String((e as Error)?.message ?? e);
  const code = m.match(/custom program error: 0x([0-9a-f]+)/i)?.[1] ?? m.match(/"Custom":(\d+)/)?.[1];
  if (code) {
    const n = m.includes("0x") ? parseInt(code, 16) : Number(code);
    if (B.ERRORS[n]) return `${B.ERRORS[n]} (${m.slice(0, 120)})`;
  }
  return m.slice(0, 300);
}
