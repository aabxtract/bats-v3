// Devnet checks for BATS privacy on Helius Privacy Rings (@heliuslabs/spr, formerly @heliuslabs/zolana), before building it into the app:
//   node --env-file=../.env scripts/private-devnet.ts <step> [mint]
//   setup            register the wallet's shielded address (once) and deposit 0.05 SOL privately
//   balance          sync and print the private SOL balance
//   back <mint>      private backing: withdraw 0.01 SOL from the ring straight to the vault PDA
//   borrow <mint>    private loan: BATS borrow + ring deposit of the proceeds, in ONE transaction
//   spl <mint>       Token-2022 support: deposit SPL_AMOUNT (default 1,000,000 base units) privately, read it back, withdraw it
// Env: SOLANA_KEYPAIR (wallet file), HELIUS_API_KEY.
import { readFileSync } from "node:fs";
import {
  address, createKeyPairSignerFromPrivateKeyBytes, getSignatureFromTransaction, sendAndConfirmTransactionFactory,
  signTransactionWithSigners, type Address, type KeyPairSigner, type Transaction,
} from "@solana/kit";
import {
  LocalKeys, ShieldedKeypair, SigningKey, SOL_MINT, Wallet, buildDepositTransaction, buildRegistrationTransaction,
  buildWithdrawalTransaction, createSprClient, syncWallet, SPL_TOKEN_2022_PROGRAM_ID, type Bytes32,
} from "@heliuslabs/spr";
import { SignedTeePolicy } from "@heliuslabs/spr/client";
import * as B from "@bats/sdk";

function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing required env var: ${name}`);
  return v;
}

const key = requireEnv("HELIUS_API_KEY");
const RPC = `https://devnet.helius-rpc.com/?api-key=${key}`;
const client = await createSprClient({
  solanaRpcUrl: RPC,
  solanaRpcSubscriptionsUrl: RPC.replace(/^https/, "wss"),
  // Helius unified Privacy Rings endpoint (method appended per call): https://www.helius.dev/docs/api-reference/privacy
  // SPR_URL=https://devnet.usebats.xyz/api/spr tests the site's proxy (key added server-side) instead of Helius directly.
  indexerUrl: process.env.SPR_URL ?? "https://devnet.helius-rpc.com/v1/spr",
  // The prover takes the API key in its URL (the apiKey option only covers the indexer), as in Helius's live TEE test.
  proverUrl: process.env.SPR_URL ?? `https://devnet.helius-rpc.com/v1/spr?api-key=${key}`,
  ...(process.env.SPR_URL ? {} : { apiKey: key }),
  proverTee: SignedTeePolicy.forNetwork("devnet"),
  // DEBUG_PRIVACY=1 logs each privacy API call (method, request params, response head); the API key is masked.
  ...(process.env.DEBUG_PRIVACY ? { fetch: debugFetch } : {}),
});

async function debugFetch(input: RequestInfo | URL, init?: RequestInit) {
  const url = String(input instanceof Request ? input.url : input);
  const res = await fetch(input, init);
  if (url.includes("/v1/spr") || url.includes("/api/spr")) {
    const body = await res.clone().text();
    const method = (url.split(/\/(?:v1|api)\/spr\/?/)[1] ?? "").split("?")[0] || "(root)";
    console.log(`[spr] ${method} req=${String(init?.body ?? "").slice(0, 300)}`);
    console.log(`[spr] ${method} ${res.status} res=${body.slice(0, 600)}`);
  }
  return res;
}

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
    const err = e as { causeCode?: string; cause?: { details?: unknown; cause?: unknown; message?: string } };
    console.log(`  (indexer unavailable: ${err.causeCode ?? (e as Error).message})`);
    if (process.env.DEBUG_PRIVACY) console.log(JSON.stringify({ details: err.cause?.details, cause: String(err.cause?.cause ?? ""), msg: err.cause?.message }).slice(0, 800));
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
  const tx = await buildWithdrawalTransaction({ client, wallet, keys, feePayer: me.address, recipient: vault, amount: BigInt(process.env.BACK_LAMPORTS ?? "10000000") });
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
} else if (step === "spl") {
  const mint = address(arg);
  const prog = SPL_TOKEN_2022_PROGRAM_ID;
  const src = await B.ata(me.address, mint, prog);
  const amount = BigInt(process.env.SPL_AMOUNT ?? "1000000");
  const reg = await buildRegistrationTransaction({ client, owner: me.address, address: keypair.shieldedAddress() });
  if (reg) await submit(reg, "register");
  const dep = await buildDepositTransaction({
    client, feePayer: me.address, recipient: keypair.shieldedAddress(), asset: mint, splTokenAccount: src, splTokenProgram: prog, amount,
  } as never);
  const slot = await submit(dep, `private deposit of ${amount} (Token-2022 ${mint})`);
  await sync(slot);
  console.log("private token balance", String(wallet.balance(mint).amount));
  const wd = await buildWithdrawalTransaction({
    client, wallet, keys, feePayer: me.address, recipient: me.address, amount, asset: mint, splTokenProgram: prog,
  } as never);
  const slot2 = await submit(wd, "private withdrawal back to the wallet");
  await sync(slot2);
  console.log("private token balance after withdrawal", String(wallet.balance(mint).amount));
} else {
  console.log(readFileSync(new URL(import.meta.url), "utf8").split("\n").slice(0, 8).join("\n"));
}
process.exit(0);
