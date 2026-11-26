// Shared keeper context: env, connections, keeper key, DB, and send helpers.
import bs58 from "bs58";
import { Connection, Keypair, PublicKey, type Transaction, type VersionedTransaction } from "@solana/web3.js";
import { createSolanaRpc } from "@solana/kit";
import * as B from "@bats/sdk";
import * as D from "@bats/db";

export type Env = Record<string, string | undefined>;
export function requireEnv(name: string, env: Env = process.env): string {
  const value = env[name];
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

/** Build the keeper context from an env (process.env in Node, Worker bindings on Cloudflare) and a DB. */
export function makeCtx(env: Env, db: D.Db): Ctx {
  const url = requireEnv("RPC_URL", env);
  const rpc = createSolanaRpc(url);
  return {
    conn: new Connection(url, "confirmed"),
    rpc,
    fetcher: B.rpcFetcher(rpc),
    keeper: Keypair.fromSecretKey(bs58.decode(requireEnv("KEEPER_KEY", env))),
    db,
    dbcConfigs: requireEnv("DBC_CONFIG", env).split(",").map((s) => new PublicKey(s.trim())),
    log: (m) => console.log(`${new Date().toISOString()} ${m}`),
  };
}

/**
 * Wait for a signature by polling getSignatureStatuses (no websockets: they don't work in Workers).
 * Throws if the transaction failed on-chain, or if the blockhash expired without it landing.
 */
export async function confirm(c: Ctx, sig: string, lastValidBlockHeight: number): Promise<void> {
  for (;;) {
    const { value } = await c.conn.getSignatureStatuses([sig], { searchTransactionHistory: false });
    const st = value[0];
    if (st?.err) throw new Error(`${sig} failed: ${JSON.stringify(st.err)}`);
    if (st && (st.confirmationStatus === "confirmed" || st.confirmationStatus === "finalized")) return;
    if ((await c.conn.getBlockHeight("confirmed")) > lastValidBlockHeight) {
      // One last look: it may have landed in the final blocks.
      const again = (await c.conn.getSignatureStatuses([sig], { searchTransactionHistory: true })).value[0];
      if (again && !again.err) return;
      throw new Error(`${sig} expired without landing`);
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
}

/** Sign with the keeper, send, confirm. */
export async function sendV0(c: Ctx, tx: VersionedTransaction, lastValidBlockHeight: number): Promise<string> {
  tx.sign([c.keeper]);
  const sig = await c.conn.sendRawTransaction(tx.serialize());
  await confirm(c, sig, lastValidBlockHeight);
  return sig;
}
export async function sendLegacy(c: Ctx, tx: Transaction): Promise<string> {
  const { blockhash, lastValidBlockHeight } = await c.conn.getLatestBlockhash("confirmed");
  tx.recentBlockhash = blockhash;
  tx.feePayer = c.keeper.publicKey;
  tx.sign(c.keeper);
  const sig = await c.conn.sendRawTransaction(tx.serialize());
  await confirm(c, sig, lastValidBlockHeight);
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
