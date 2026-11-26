// Size check for borrow + Jupiter swap in one v0 transaction (nothing is sent).
import {
  address, appendTransactionMessageInstructions, compileTransaction, compressTransactionMessageUsingAddressLookupTables,
  createSolanaRpc, createTransactionMessage, getTransactionEncoder, pipe, setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash, blockhash,
} from "@solana/kit";
import * as B from "@bats/sdk";
import { computeUnitLimitIx, quoteSolToUsdc, swapInstructions } from "../apps/web/src/lib/jupiter.ts";

const user = address("DNjv2E4WPQDB1JxqkN4JH52E3UJdE5cLcB7oo5rtHAJp");
const view = (await B.loadVault(B.rpcFetcher(createSolanaRpc("https://api.devnet.solana.com")), address("4Pbc6t158y9D9jCuQbw9QahKP6PjSvCYWybSDEMV6oKT")))!;
const { ixs } = await B.borrowIxs(view, { borrower: user, collateral: 1_000_000_000n, termSecs: 86_400n });
const swap = await swapInstructions(await quoteSolToUsdc(50_000_000n), user);
const msg = pipe(
  createTransactionMessage({ version: 0 }),
  (m) => setTransactionMessageFeePayer(user, m),
  (m) => setTransactionMessageLifetimeUsingBlockhash({ blockhash: blockhash("11111111111111111111111111111111"), lastValidBlockHeight: 0n }, m),
  (m) => appendTransactionMessageInstructions([computeUnitLimitIx(swap.computeUnits + 150_000), ...ixs, ...swap.instructions], m),
);
const plain = getTransactionEncoder().encode(compileTransaction(msg)).length;
const packed = getTransactionEncoder().encode(compileTransaction(compressTransactionMessageUsingAddressLookupTables(msg, swap.lookupTables))).length;
console.log(`instructions: ${ixs.length} borrow + ${swap.instructions.length} swap + 1 budget`);
console.log(`size without lookup tables: ${plain} bytes; with: ${packed} bytes (limit 1232) -> ${packed <= 1232 ? "FITS" : "TOO BIG"}`);
