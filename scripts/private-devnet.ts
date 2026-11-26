// Devnet checks for BATS privacy on Helius Privacy Rings (@heliuslabs/zolana), before building it into the app:
//   node --env-file=../.env scripts/private-devnet.ts <step> [mint]
//   setup            register the wallet's shielded address (once) and deposit 0.05 SOL privately
//   balance          sync and print the private SOL balance
//   back <mint>      private backing: withdraw 0.01 SOL from the ring straight to the vault PDA
//   borrow <mint>    private loan: BATS borrow + ring deposit of the proceeds, in ONE transaction
// Env: SOLANA_KEYPAIR (wallet file), HELIUS_API_KEY.
import { readFileSync } from "node:fs";
import {
  address, createKeyPairSignerFromPrivateKeyBytes, getSignatureFromTransaction, sendAndConfirmTransactionFactory,
  signTransactionWithSigners, type Address, type KeyPairSigner, type Transaction,
} from "@solana/kit";
import {
  LocalKeys, ShieldedKeypair, SigningKey, SOL_MINT, Wallet, buildDepositTransaction, buildRegistrationTransaction,
  buildWithdrawalTransaction, createZolanaClient, syncWallet, type Bytes32,
} from "@heliuslabs/zolana";
import { SignedTeePolicy } from "@heliuslabs/zolana/client";
import * as B from "@bats/sdk";

function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing required env var: ${name}`);
  return v;
}

const key = requireEnv("HELIUS_API_KEY");
const RPC = `https://devnet.helius-rpc.com/?api-key=${key}`;
const client = await createZolanaClient({
  solanaRpcUrl: RPC,
  solanaRpcSubscriptionsUrl: RPC.replace(/^https/, "wss"),
  indexerUrl: "https://d34xe1hqb2ibg2.cloudfront.net",
  proverUrl: "https://dd73hh473h6ha.cloudfront.net",
  apiKey: key,
  proverTee: SignedTeePolicy.forNetwork("devnet"),
});

const secret = Uint8Array.from(JSON.parse(readFileSync(requireEnv("SOLANA_KEYPAIR"), "utf8")));
const seed = secret.slice(0, 32) as Bytes32;
const me: KeyPairSigner = await createKeyPairSignerFromPrivateKeyBytes(seed);
const keypair = ShieldedKeypair.fromKeypair(SigningKey.fromEd25519Bytes(seed));
const wallet = new Wallet({ identity: keypair.shieldedAddress() });
const keys = LocalKeys.fromKeypair(keypair, client.proofService);
const sendAndConfirm = sendAndConfirmTransactionFactory({ rpc: client.solanaRpc, rpcSubscriptions: client.solanaRpcSubscriptions });
const fetcher = B.rpcFetcher(client.solanaRpc as never);

async function submit(tx: Transaction, label: string) {
  const signed = await signTransactionWithSigners([me], tx);
  await sendAndConfirm(signed as never, { commitment: "confirmed" });
  const sig = getSignatureFromTransaction(signed);
  console.log(`ok  ${label}  https://solscan.io/tx/${sig}?cluster=devnet`);
  return client.confirmTransaction(sig);
}
/** Private balance via the Photon indexer, or null when the indexer refuses us (alpha access). */
async function sync(slot?: bigint | number): Promise<bigint | null> {
  try {
    await syncWallet({ client, wallet, keys, ...(slot === undefined ? {} : { config: { requireSlot: slot as never } }) });
    return wallet.balance(SOL_MINT).amount;
  } catch (e) {
    console.log(`  (indexer unavailable: ${(e as { causeCode?: string }).causeCode ?? (e as Error).message})`);
    return null;
  }
}
const sol = (l: bigint | null) => l === null ? "unknown" : `${(Number(l) / 1e9).toFixed(6)} SOL`;
const vaultLamports = async (mint: Address) => (await fetcher([await B.vaultPda(mint)]))[0]?.lamports ?? 0n;

const [step, arg] = process.argv.slice(2);
process.on("unhandledRejection", (e) => { console.error("FAILED:", (e as Error)?.message ?? e); process.exit(1); });

if (step === "setup") {
  const reg = await buildRegistrationTransaction({ client, owner: me.address, address: keypair.shieldedAddress() });
  if (reg) await submit(reg, "register"); else console.log("already registered");
  const slot = await submit(await buildDepositTransaction({ client, feePayer: me.address, recipient: keypair.shieldedAddress(), amount: 50_000_000n }), "deposit 0.05 SOL");
  console.log("private balance", sol(await sync(slot)));
} else if (step === "balance") {
  console.log("private balance", sol(await sync()));
} else if (step === "back") {
  const mint = address(arg);
  const vault = await B.vaultPda(mint);
  console.log("private balance", sol(await sync()));
  const before = await vaultLamports(mint);
  const tx = await buildWithdrawalTransaction({ client, wallet, keys, feePayer: me.address, recipient: vault, amount: 10_000_000n });
  const slot = await submit(tx, `private back: ring -> vault ${vault}`);
  const after = await vaultLamports(mint);
  console.log(`vault lamports ${before} -> ${after} (+${after - before})`);
  console.log("private balance", sol(await sync(slot)));
} else if (step === "borrow") {
  const mint = address(arg);
  const v = (await B.loadVault(fetcher, mint))!;
  const bal = await B.ata(me.address, mint, v.vault.tokenProgram);
  const tokens = BigInt((await client.solanaRpc.getTokenAccountBalance(bal).send()).value.amount);
  const collateral = tokens / 10n; // 10% of holdings
  const { ixs, quote } = await B.borrowIxs(v, { borrower: me.address, collateral, termSecs: 86_400n });
  console.log(`borrow: collateral ${collateral}, principal ${sol(quote.principal)}, to borrower ${sol(quote.toBorrower)} -> straight into the ring`);
  console.log("private balance before", sol(await sync()));
  // The floor never falls, so the on-chain payout is >= quote.toBorrower: depositing the quote can't overdraw.
  const tx = await buildDepositTransaction({
    client, feePayer: me.address, recipient: keypair.shieldedAddress(), amount: quote.toBorrower, setupInstructions: ixs,
  });
  const slot = await submit(tx, "private loan: borrow + ring deposit (one tx)");
  console.log("private balance after", sol(await sync(slot)));
  const loan = await B.loadLoan(fetcher, mint, me.address);
  console.log(loan ? `loan open: principal ${sol(loan.principal)}, collateral ${loan.collateral}` : "NO LOAN FOUND");
} else {
  console.log(readFileSync(new URL(import.meta.url), "utf8").split("\n").slice(0, 8).join("\n"));
}
process.exit(0);
