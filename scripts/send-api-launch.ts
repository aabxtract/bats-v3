// Signs a transaction returned by POST /api/launch as the creator and sends it (devnet end-to-end check).
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { Connection, Keypair, VersionedTransaction } from "@solana/web3.js";
const j = JSON.parse(readFileSync(process.argv[2], "utf8"));
const me = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(process.env.SOLANA_KEYPAIR!.replace(/^~/, homedir()), "utf8"))));
const conn = new Connection(process.env.RPC_URL!, "confirmed");
const tx = VersionedTransaction.deserialize(Buffer.from(j.transaction, "base64"));
tx.sign([me]);
const sig = await conn.sendRawTransaction(tx.serialize());
const bh = await conn.getLatestBlockhash();
const r = await conn.confirmTransaction({ signature: sig, ...bh }, "confirmed");
console.log(r.value.err ? `failed ${JSON.stringify(r.value.err)}` : `ok mint ${j.mint} https://solscan.io/tx/${sig}?cluster=devnet`);
process.exit(0);
