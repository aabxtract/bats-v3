// Private creator payouts: for creators who chose private payouts (signed, see /creators/:wallet/payout), deposit their
// held fee share straight into their Helius Privacy Rings balance. Runs in Node (GitHub Actions, hourly): the privacy
// SDK compiles WebAssembly at runtime, which Cloudflare Workers don't allow.
//   RPC_URL (Helius, with ?api-key=)  KEEPER_KEY (base58)  CLOUDFLARE_API_TOKEN  CLOUDFLARE_ACCOUNT_ID  D1_DATABASE_ID
//   optional: PAYOUT_MIN_SOL (0.01)  PAYOUT_RESERVE_SOL (0.05)
// Double-pay safety: sign -> record the ledger row under that signature -> send. A failed send deletes the row.
import bs58 from "bs58";
import {
  createKeyPairSignerFromBytes, getBase64EncodedWireTransaction, getSignatureFromTransaction, signTransactionWithSigners,
  type Address,
} from "@solana/kit";
import { buildDepositTransaction, createSprClient } from "@heliuslabs/spr";
import { SignedTeePolicy } from "@heliuslabs/spr/client";
import * as D from "@bats/db";

function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing required env var: ${name}`);
  return v;
}
const lamports = (name: string, dflt: number) => BigInt(Math.round(Number(process.env[name] ?? dflt) * 1e9));

const rpcUrl = new URL(requireEnv("RPC_URL"));
const apiKey = rpcUrl.searchParams.get("api-key");
if (!apiKey || !rpcUrl.hostname.endsWith("helius-rpc.com")) throw new Error("RPC_URL must be a Helius URL with ?api-key=");
const network = rpcUrl.hostname.startsWith("devnet") ? "devnet" : "mainnet";
const gateway = `https://${rpcUrl.hostname}/v1/spr`;

const db = D.d1Http(requireEnv("CLOUDFLARE_ACCOUNT_ID"), requireEnv("D1_DATABASE_ID"), requireEnv("CLOUDFLARE_API_TOKEN"));
const keeper = await createKeyPairSignerFromBytes(bs58.decode(requireEnv("KEEPER_KEY")));
const MIN = lamports("PAYOUT_MIN_SOL", 0.01);
const RESERVE = lamports("PAYOUT_RESERVE_SOL", 0.05);
const log = (m: string) => console.log(`${new Date().toISOString()} ${m}`);

const privateSet = await D.privateCreators(db);
const due = (await D.creatorBalances(db)).filter((b) => privateSet.has(b.creator) && b.owed >= MIN);
log(`[${network}] ${privateSet.size} creators chose private payouts; ${due.length} due`);
if (!due.length) process.exit(0);

const client = await createSprClient({
  solanaRpcUrl: rpcUrl.toString(),
  solanaRpcSubscriptionsUrl: rpcUrl.toString().replace(/^https/, "wss"),
  indexerUrl: gateway,
  proverUrl: `${gateway}?api-key=${apiKey}`,
  apiKey,
  proverTee: SignedTeePolicy.forNetwork(network),
});

let paid = 0;
for (const { creator, owed } of due) {
  const balance = BigInt((await client.solanaRpc.getBalance(keeper.address, { commitment: "confirmed" }).send()).value);
  if (balance - owed < RESERVE) {
    log(`skip ${creator}: keeper balance ${balance} too low to pay ${owed} and keep ${RESERVE}`);
    continue;
  }
  let tx;
  try {
    // Recipient is the creator's Solana address: the SDK looks up their registered private keys on-chain.
    tx = await buildDepositTransaction({ client, feePayer: keeper.address, recipient: creator as Address, amount: owed });
  } catch (e) {
    const code = (e as { code?: string; causeCode?: string }).causeCode ?? (e as { code?: string }).code ?? (e as Error).message;
    log(`skip ${creator}: ${code === "WALLET_RECIPIENT_NOT_REGISTERED" ? "no registered private address (they need to set it up on the Creators page)" : code}`);
    continue;
  }
  const signed = await signTransactionWithSigners([keeper], tx);
  const sig = getSignatureFromTransaction(signed);
  await D.addLedger(db, { job: "payout", creator, paid: owed, sig, note: "private: Privacy Rings deposit" });
  try {
    await client.solanaRpc.sendTransaction(getBase64EncodedWireTransaction(signed), { encoding: "base64" }).send();
    await client.confirmTransaction(sig);
    log(`paid ${creator} ${owed} lamports privately: ${sig}`);
    paid++;
  } catch (e) {
    await db.run("DELETE FROM ledger WHERE sig = ?", sig); // not paid: keep it owed
    log(`payout to ${creator} failed, still owed: ${(e as Error).message.slice(0, 200)}`);
  }
}
log(`done: ${paid}/${due.length} paid`);
process.exit(0);
