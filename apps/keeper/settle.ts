// Keeper job: settle expired, unpaid loans (burns collateral, raises the floor). Run every 10 minutes.
//   RPC_URL=... KEEPER_KEY=<base58 secret> node apps/keeper/settle.ts [--once]
import bs58 from "bs58";
import {
  appendTransactionMessageInstructions, createKeyPairSignerFromBytes, createSolanaRpc, createSolanaRpcSubscriptions,
  createTransactionMessage, getBase64Encoder, getSignatureFromTransaction, pipe, sendAndConfirmTransactionFactory,
  setTransactionMessageFeePayerSigner, setTransactionMessageLifetimeUsingBlockhash, signTransactionMessageWithSigners,
} from "@solana/kit";
import * as B from "@bats/sdk";

export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required env var: ${name}`);
  return value;
}

const RPC_URL = requireEnv("RPC_URL");
const rpc = createSolanaRpc(RPC_URL);
const sendAndConfirm = sendAndConfirmTransactionFactory({ rpc, rpcSubscriptions: createSolanaRpcSubscriptions(RPC_URL.replace(/^http/, "ws")) });
const fetcher = B.rpcFetcher(rpc);
const b64 = getBase64Encoder();

async function runOnce() {
  const keeper = await createKeyPairSignerFromBytes(bs58.decode(requireEnv("KEEPER_KEY")));
  const loans = await rpc
    .getProgramAccounts(B.FLOOR_PROGRAM, { encoding: "base64", filters: [{ dataSize: BigInt(B.LOAN_LEN) }] })
    .send();
  const now = BigInt(Math.floor(Date.now() / 1000));
  const expired = loans.map((l) => B.decodeLoan(b64.encode(l.account.data[0]) as Uint8Array)).filter((l) => l.expiresAt < now - 30n);
  console.log(`${new Date().toISOString()} loans=${loans.length} expired=${expired.length}`);

  const vaultMints = new Map<string, string>();
  for (const loan of expired) {
    try {
      let mint = vaultMints.get(loan.vault);
      if (!mint) {
        const [v] = await fetcher([loan.vault]);
        mint = B.decodeVault(v!.data).mint;
        vaultMints.set(loan.vault, mint);
      }
      const view = (await B.loadVault(fetcher, mint as B.VaultState["mint"]))!;
      const ixs = await B.settleIxs(view, { caller: keeper.address, borrower: loan.borrower });
      const { value: bh } = await rpc.getLatestBlockhash().send();
      const tx = await pipe(
        createTransactionMessage({ version: 0 }),
        (m) => setTransactionMessageFeePayerSigner(keeper, m),
        (m) => setTransactionMessageLifetimeUsingBlockhash(bh, m),
        (m) => appendTransactionMessageInstructions(ixs, m),
        (m) => signTransactionMessageWithSigners(m),
      );
      await sendAndConfirm(tx as Parameters<typeof sendAndConfirm>[0], { commitment: "confirmed" });
      // Ledger line: every keeper action with its signature.
      console.log(JSON.stringify({ job: "settle", vault: loan.vault, borrower: loan.borrower, principal: loan.principal.toString(), sig: getSignatureFromTransaction(tx) }));
    } catch (e) {
      console.error(`settle failed for ${loan.borrower} on ${loan.vault}:`, (e as Error).message);
    }
  }
}

if (process.argv.includes("--once")) {
  await runOnce();
} else {
  await runOnce();
  setInterval(() => runOnce().catch((e) => console.error(e)), 10 * 60 * 1000);
}
