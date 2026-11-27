// Helius Solana Privacy Rings in the browser (@heliuslabs/spr, loaded on demand).
// Keys: the wallet signs the SDK's fixed derivation message once; the signature is the derivation seed, kept in memory
// only. Indexer + prover traffic goes through our /v1/spr proxy so the Helius API key never reaches the browser.
import type { Address, Instruction, Transaction } from "@solana/kit";
import { getBase58Encoder, getTransactionEncoder } from "@solana/kit";
import { IS_DEVNET, RPC_URL } from "./env";

type Spr = typeof import("@heliuslabs/spr");
type SprClientMod = typeof import("@heliuslabs/spr/client");
type SprKeypairMod = typeof import("@heliuslabs/spr/keypair");

export interface PrivateSession {
  /** Private (shielded) address of this wallet. */
  shieldedAddress: unknown;
  balance(): Promise<bigint>;
  /** BATS borrow (setup instructions) + deposit of `amount` lamports into this wallet's private balance, one tx. */
  borrowTx(borrowIxs: Instruction[], amount: bigint): Promise<Uint8Array>;
  /** Withdraw `amount` lamports from the private balance straight to `vault` (private backing). */
  backTx(vault: Address, amount: bigint): Promise<Uint8Array>;
  /** One-time registration so others (e.g. the BATS keeper paying creators) can send to this wallet privately.
   *  Undefined when this wallet is already registered with these keys. */
  registrationTx(): Promise<Uint8Array | undefined>;
  /** Call after a confirmed private transaction so the next build sees the new state. */
  refresh(signature?: string): Promise<void>;
}

let mods: Promise<[Spr, SprClientMod, SprKeypairMod]> | null = null;
const load = () => (mods ??= Promise.all([import("@heliuslabs/spr"), import("@heliuslabs/spr/client"), import("@heliuslabs/spr/keypair")]));

/** The exact bytes the wallet must sign to derive its private keys (Solana off-chain message v0). */
export async function derivationMessage(owner: Address): Promise<Uint8Array> {
  const [, , kp] = await load();
  return kp.ed25519DerivationMessage(getBase58Encoder().encode(owner) as never);
}

export async function openSession(owner: Address, derivationSeed: Uint8Array): Promise<PrivateSession> {
  const [spr, clientMod] = await load();
  const proxy = `${window.location.origin}/v1/spr`; // same path as Helius (prover auth covers the path)
  const client = await spr.createSprClient({
    solanaRpcUrl: RPC_URL,
    solanaRpcSubscriptionsUrl: RPC_URL.replace(/^http/, "ws"),
    indexerUrl: proxy,
    proverUrl: proxy,
    proverTee: clientMod.SignedTeePolicy.forNetwork(IS_DEVNET ? "devnet" : "mainnet"),
  });
  const keys = spr.LocalKeys.fromDerivationSeed({ solanaPublicKey: owner, derivationSeed }, client.proofService);
  const wallet = new spr.Wallet({ identity: keys.address() });
  const encode = (tx: Transaction) => new Uint8Array(getTransactionEncoder().encode(tx));
  let synced = false;
  const sync = async (signature?: string) => {
    const slot = signature ? await client.confirmTransaction(signature as never) : undefined;
    await spr.syncWallet({ client, wallet, keys, ...(slot === undefined ? {} : { config: { requireSlot: slot } }) });
    synced = true;
  };
  return {
    shieldedAddress: keys.address(),
    async balance() {
      if (!synced) await sync();
      return wallet.balance(spr.SOL_MINT).amount;
    },
    async borrowTx(borrowIxs, amount) {
      const tx = await spr.buildDepositTransaction({
        client, feePayer: owner, recipient: keys.address(), amount, setupInstructions: borrowIxs,
      });
      return encode(tx);
    },
    async backTx(vault, amount) {
      if (!synced) await sync();
      const tx = await spr.buildWithdrawalTransaction({ client, wallet, keys, feePayer: owner, recipient: vault, amount });
      return encode(tx);
    },
    async registrationTx() {
      const tx = await spr.buildRegistrationTransaction({ client, owner, address: keys.address() });
      return tx === undefined ? undefined : encode(tx);
    },
    refresh: sync,
  };
}

/** The exact text a creator signs to choose payouts. Must match payoutPrefMessage in packages/db (verified server-side). */
export function payoutPrefMessage(creator: string, priv: boolean, ts: number): string {
  return `BATS payout preference
wallet: ${creator}
payouts: ${priv ? "private" : "public"}
time: ${ts}`;
}
