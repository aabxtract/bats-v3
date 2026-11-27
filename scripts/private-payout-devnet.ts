// Devnet end-to-end check of private creator payouts, run locally (no keys leave this machine):
//   node --env-file=../.env scripts/private-payout-devnet.ts prefer|run
//   prefer  sign "payouts: private" with SOLANA_KEYPAIR's wallet and save it via the live API
//   run     run apps/keeper/src/private-payouts.ts against the live D1 with this wallet as keeper
// Env: SOLANA_KEYPAIR (wallet file), HELIUS_API_KEY, CLOUDFLARE_API_TOKEN (all from .env / the shell).
import { readFileSync } from "node:fs";
import bs58 from "bs58";
import { createKeyPairSignerFromBytes, signBytes } from "@solana/kit";

const API = process.env.INDEXER_URL ?? "https://devnet-api.usebats.xyz";
const secret = Uint8Array.from(JSON.parse(readFileSync(process.env.SOLANA_KEYPAIR!, "utf8")));
const me = await createKeyPairSignerFromBytes(secret);
const [step] = process.argv.slice(2);

if (step === "prefer") {
  const ts = Math.floor(Date.now() / 1000);
  const msg = `BATS payout preference\nwallet: ${me.address}\npayouts: private\ntime: ${ts}`;
  const signature = bs58.encode(await signBytes(me.keyPair.privateKey, new TextEncoder().encode(msg)));
  const r = await fetch(`${API}/creators/${me.address}/payout`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ private: true, ts, signature }),
  });
  console.log(r.status, await r.text());
} else if (step === "run") {
  process.env.RPC_URL = `https://devnet.helius-rpc.com/?api-key=${process.env.HELIUS_API_KEY}`;
  process.env.KEEPER_KEY = bs58.encode(secret);
  process.env.CLOUDFLARE_ACCOUNT_ID ??= "73df0144c5dd1317bc5f8b10247788f8";
  process.env.D1_DATABASE_ID ??= "1d1f14b4-014d-41bf-afda-d57991a7a3a0";
  await import("../apps/keeper/src/private-payouts.ts");
} else {
  console.log("usage: prefer | run");
}
