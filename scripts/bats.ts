// BATS CLI — every floor-program instruction from the command line.
//   SOLANA_KEYPAIR=~/.config/solana/id.json RPC_URL=https://api.devnet.solana.com node scripts/bats.ts <cmd> [args]
// Commands:
//   init-config <treasury> <maxBackingSol> <launchAuthority>
//   set-config <treasury> <maxBackingSol> <paused 0|1> <launchAuthority>
//   set-admin <newAdmin>                         set-creator <mint> <creator>
//   test-mint <supplyWhole> [decimals]           (devnet: SPL mint, full supply to you, authorities revoked)
//   attach <mint> [floorBps]                     back <mint> <sol>
//   redeem <mint> <amountWhole>                  borrow <mint> <amountWhole> <days>
//   repay <mint>                                 extend <mint> <days>
//   settle <mint> <borrower>                     show <mint> [wallet]
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import {
  address, appendTransactionMessageInstructions, createKeyPairSignerFromBytes, createSolanaRpc, createSolanaRpcSubscriptions,
  createTransactionMessage, generateKeyPairSigner, getSignatureFromTransaction, pipe, sendAndConfirmTransactionFactory,
  setTransactionMessageFeePayerSigner, setTransactionMessageLifetimeUsingBlockhash, signTransactionMessageWithSigners,
  type Address, type Instruction, type KeyPairSigner, type TransactionSigner,
} from "@solana/kit";
import { getCreateAccountInstruction } from "@solana-program/system";
import {
  getInitializeMint2Instruction, getMintToCheckedInstruction, getSetAuthorityInstruction, AuthorityType, getMintSize,
} from "@solana-program/token";
import * as B from "@bats/sdk";
import { assertCluster } from "./cluster.ts";

function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing required env var: ${name}`);
  return v;
}
const rpcUrl = requireEnv("RPC_URL");
const rpc = createSolanaRpc(rpcUrl);
const rpcSubs = createSolanaRpcSubscriptions(rpcUrl.replace(/^http/, "ws"));
const sendAndConfirm = sendAndConfirmTransactionFactory({ rpc, rpcSubscriptions: rpcSubs });
const fetcher = B.rpcFetcher(rpc);

async function loadSigner(): Promise<KeyPairSigner> {
  const p = requireEnv("SOLANA_KEYPAIR").replace(/^~/, homedir());
  return createKeyPairSignerFromBytes(Uint8Array.from(JSON.parse(readFileSync(p, "utf8"))));
}

/** Attach signer objects to matching signer metas so kit signs them. */
function signed(ixs: Instruction[], ...signers: TransactionSigner[]): Instruction[] {
  return ixs.map((ix) => ({
    ...ix,
    accounts: ix.accounts?.map((m) => {
      const s = signers.find((x) => x.address === m.address);
      return s && m.role >= 2 ? { ...m, signer: s } : m;
    }),
  })) as Instruction[];
}

async function send(payer: KeyPairSigner, ixs: Instruction[], extra: TransactionSigner[] = []) {
  const { value: bh } = await rpc.getLatestBlockhash().send();
  const tx = await pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayerSigner(payer, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash(bh, m),
    (m) => appendTransactionMessageInstructions(signed(ixs, payer, ...extra), m),
    (m) => signTransactionMessageWithSigners(m),
  );
  try {
    await sendAndConfirm(tx as Parameters<typeof sendAndConfirm>[0], { commitment: "confirmed" });
  } catch (e) {
    const code = String((e as Error)?.message ?? e).match(/custom program error: 0x([0-9a-f]+)/)?.[1];
    if (code) throw new Error(`BATS error ${B.ERRORS[parseInt(code, 16)] ?? code}`);
    throw e;
  }
  const sig = getSignatureFromTransaction(tx);
  const cluster = rpcUrl.includes("devnet") ? "?cluster=devnet" : "";
  console.log(`ok  https://solscan.io/tx/${sig}${cluster}`);
  return sig;
}

const SOL = 1_000_000_000;
const sol = (x: string) => BigInt(Math.round(Number(x) * SOL));
const fmt = (l: bigint) => `${(Number(l) / SOL).toFixed(9)} SOL`;
const whole = (x: string, decimals: number) => BigInt(Math.round(Number(x) * 10 ** decimals));
const days = (x: string) => BigInt(Math.round(Number(x) * 86_400));

async function vaultOrDie(mint: Address) {
  const v = await B.loadVault(fetcher, mint);
  if (!v) throw new Error(`No BATS vault for ${mint}. Run: attach ${mint}`);
  return v;
}

async function show(mint: Address, wallet?: Address) {
  const v = await vaultOrDie(mint);
  console.log({
    vault: v.vaultAddress, tokenProgram: v.vault.tokenProgram, creator: v.vault.creator, floorBps: v.vault.floorBps,
    backing: fmt(v.floor.backing), liquid: fmt(v.floor.liquid), debt: fmt(v.vault.debt),
    supply: v.floor.supply.toString(), decimals: v.mintInfo.decimals,
    floorPerToken: `${B.floorPerToken(v).toExponential(6)} SOL`,
    maxNewLoan: fmt(B.maxNewPrincipal(v.floor.backing, v.vault.debt, v.floor.liquid)),
    paused: v.config.paused, cap: v.config.maxBacking === 0n ? "none" : fmt(v.config.maxBacking),
  });
  if (wallet) {
    const l = await B.loadLoan(fetcher, mint, wallet);
    console.log(l ? { loan: { collateral: l.collateral.toString(), principal: fmt(l.principal), expires: new Date(Number(l.expiresAt) * 1000).toISOString() } } : "no open loan");
  }
}

async function main() {
  const [cmd, ...a] = process.argv.slice(2);
  if (!cmd) { console.log(readFileSync(new URL(import.meta.url), "utf8").split("\n").slice(1, 10).join("\n")); return; }
  await assertCluster(rpcUrl);
  const me = await loadSigner();
  const config = await B.configPda();
  switch (cmd) {
    case "init-config":
      return send(me, [B.initConfigIx({ admin: me.address, config, programData: await B.programDataPda(), treasury: address(a[0]), maxBacking: sol(a[1]), launchAuthority: address(a[2]) })]);
    case "set-config":
      return send(me, [B.setConfigIx({ admin: me.address, config, treasury: address(a[0]), maxBacking: sol(a[1]), paused: a[2] === "1", launchAuthority: address(a[3]) })]);
    case "set-admin":
      return send(me, [B.setAdminIx({ admin: me.address, config, newAdmin: address(a[0]) })]);
    case "set-creator":
      return send(me, [B.setCreatorIx({ admin: me.address, config, vault: await B.vaultPda(address(a[0])), creator: address(a[1]) })]);
    case "test-mint": {
      const decimals = Number(a[1] ?? 6);
      const mint = await generateKeyPairSigner();
      const space = BigInt(getMintSize());
      const rent = await rpc.getMinimumBalanceForRentExemption(space).send();
      const myAta = await B.ata(me.address, mint.address, B.TOKEN_PROGRAM);
      await send(me, [
        getCreateAccountInstruction({ payer: me, newAccount: mint, lamports: rent, space, programAddress: B.TOKEN_PROGRAM }),
        getInitializeMint2Instruction({ mint: mint.address, decimals, mintAuthority: me.address, freezeAuthority: null }),
        B.createAtaIdempotentIx({ payer: me.address, ata: myAta, owner: me.address, mint: mint.address, tokenProgram: B.TOKEN_PROGRAM }),
        getMintToCheckedInstruction({ mint: mint.address, token: myAta, mintAuthority: me, amount: whole(a[0], decimals), decimals }),
        getSetAuthorityInstruction({ owned: mint.address, owner: me, authorityType: AuthorityType.MintTokens, newAuthority: null }),
      ], [mint]);
      console.log(`mint ${mint.address}`);
      return;
    }
    case "attach": {
      const mint = address(a[0]);
      const [m] = await fetcher([mint]);
      if (!m) throw new Error("mint not found");
      return send(me, await B.attachIxs({ payer: me.address, mint, tokenProgram: m.owner, floorBps: Number(a[1] ?? 0) }));
    }
    case "back":
      return send(me, await B.backIxs({ depositor: me.address, mint: address(a[0]), lamports: sol(a[1]) }));
    case "redeem": {
      const v = await vaultOrDie(address(a[0]));
      const { ixs, quote } = await B.redeemIxs(v, { holder: me.address, amount: whole(a[1], v.mintInfo.decimals) });
      console.log(`redeem pays ${fmt(quote.toHolder)}`);
      return send(me, ixs);
    }
    case "borrow": {
      const v = await vaultOrDie(address(a[0]));
      const { ixs, quote, maxPrincipal } = await B.borrowIxs(v, { borrower: me.address, collateral: whole(a[1], v.mintInfo.decimals), termSecs: days(a[2]) });
      console.log(`borrow principal ${fmt(quote.principal)}, you receive ${fmt(quote.toBorrower)} (vault can lend up to ${fmt(maxPrincipal)})`);
      return send(me, ixs);
    }
    case "repay":
      return send(me, await B.repayIxs(await vaultOrDie(address(a[0])), { borrower: me.address }));
    case "extend":
      return send(me, await B.extendIxs(await vaultOrDie(address(a[0])), { borrower: me.address, termSecs: days(a[1]) }));
    case "settle":
      return send(me, await B.settleIxs(await vaultOrDie(address(a[0])), { caller: me.address, borrower: address(a[1]) }));
    case "show":
      return show(address(a[0]), a[1] ? address(a[1]) : me.address);
    default:
      throw new Error(`unknown command ${cmd}`);
  }
}

main().then(() => process.exit(0)).catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
