// @bats/agent: BATS loans for software. An agent holds tokens in its own wallet and borrows SOL against their floor:
// no forms, no price oracle, no liquidation to manage. Same program, same terms as people get on usebats.xyz.
//
//   const bats = await BatsAgent.create({ rpcUrl, signer, maxLoanSol: 1 });
//   const q = await bats.quote({ mint, amount: "2000000" });        // whole tokens
//   const r = await bats.borrow({ mint, amount: "2000000", days: 7 }); // { signature, principal, received, source }
//   await bats.repay({ mint });
import {
  address, appendTransactionMessageInstructions, createSolanaRpc, createTransactionMessage, getBase64EncodedWireTransaction,
  getBase64Encoder, pipe, setTransactionMessageFeePayerSigner, setTransactionMessageLifetimeUsingBlockhash,
  signTransactionMessageWithSigners, signTransactionWithSigners, type Address, type Instruction, type KeyPairSigner, type Transaction,
} from "@solana/kit";
import * as B from "@bats/sdk";

export type Cluster = "devnet" | "mainnet";
export type Source = "vault" | "pool";

export interface AgentOptions {
  rpcUrl: string;
  /** The agent's wallet. It signs and pays fees; collateral comes from its token accounts. */
  signer: KeyPairSigner;
  cluster?: Cluster;
  /** Refuse any single loan above this many SOL (principal). Set it: an agent should have a ceiling. */
  maxLoanSol?: number;
  /** Refuse any single lending deposit above this many SOL. */
  maxLendSol?: number;
  /** Needed only for private loans (Helius Privacy Rings). */
  heliusApiKey?: string;
  /** The agent's 32-byte private key seed, needed only for private loans (derives its private balance keys). */
  privateSeed?: Uint8Array;
}

export interface TokenInfo {
  mint: Address; decimals: number; supply: string; floorPerTokenSol: number; backingSol: number;
  /** Most SOL the vault can lend right now. */ vaultCanLendSol: number;
  /** Lending pool, if this token has one. */ pool: { valueSol: number; availableSol: number; lentSol: number } | null;
}
export interface Quote { principalSol: number; feeSol: number; receivedSol: number; repaySol: number; source: Source; canFund: boolean; principal: bigint }
export interface LoanInfo { mint: Address; source: Source; collateral: string; owedSol: number; expiresAt: string; expired: boolean }

const LAMPORTS = 1e9;
const toSol = (l: bigint) => Number(l) / LAMPORTS;
const toLamports = (s: number) => BigInt(Math.round(s * LAMPORTS));

export class BatsAgent {
  readonly rpc: ReturnType<typeof createSolanaRpc>;
  readonly fetcher: B.Fetcher;
  readonly me: Address;
  private readonly o: AgentOptions;
  private constructor(o: AgentOptions) {
    this.o = o;
    this.rpc = createSolanaRpc(o.rpcUrl);
    this.fetcher = B.rpcFetcher(this.rpc);
    this.me = o.signer.address;
  }
  static async create(o: AgentOptions) {
    return new BatsAgent(o);
  }

  // ---------- reads ----------
  private async view(mint: string) {
    const v = await B.loadVault(this.fetcher, address(mint));
    if (!v) throw new Error(`No BATS floor for ${mint}. Attach one on usebats.xyz first.`);
    return { v, pv: await B.loadPool(this.fetcher, v) };
  }
  private toBase(amount: string, decimals: number): bigint {
    const [i, f = ""] = amount.trim().split(".");
    if (!/^\d*$/.test(i) || !/^\d*$/.test(f)) throw new Error(`Bad token amount: ${amount}`);
    return BigInt(i || "0") * 10n ** BigInt(decimals) + BigInt((f + "0".repeat(decimals)).slice(0, decimals) || "0");
  }

  /** Every token with a BATS floor (mint list straight from the program). */
  async tokens(): Promise<Address[]> {
    const b64 = getBase64Encoder();
    const r = await this.rpc.getProgramAccounts(B.FLOOR_PROGRAM, { encoding: "base64", filters: [{ dataSize: BigInt(B.VAULT_LEN) }] }).send();
    return r.map((a) => B.decodeVault(b64.encode(a.account.data[0]) as Uint8Array).mint);
  }

  async token(mint: string): Promise<TokenInfo> {
    const { v, pv } = await this.view(mint);
    return {
      mint: v.mint, decimals: v.mintInfo.decimals, supply: v.floor.supply.toString(), floorPerTokenSol: B.floorPerToken(v),
      backingSol: toSol(v.floor.backing), vaultCanLendSol: toSol(B.maxNewPrincipal(v.floor.backing, v.vault.debt, v.floor.liquid)),
      pool: pv.state ? { valueSol: toSol(pv.value), availableSol: toSol(pv.available), lentSol: toSol(pv.state.lent) } : null,
    };
  }

  /** What borrowing against `amount` whole tokens would pay, and where it would come from (pool first if it can fund it). */
  async quote(a: { mint: string; amount: string; source?: Source }): Promise<Quote> {
    const { v, pv } = await this.view(a.mint);
    const q = B.borrowQuote(this.toBase(a.amount, v.mintInfo.decimals), v.floor.backing, v.floor.supply, v.vault.creator !== null);
    const poolMax = B.poolMaxPrincipal(pv);
    const vaultMax = B.maxNewPrincipal(v.floor.backing, v.vault.debt, v.floor.liquid);
    const source: Source = a.source ?? (pv.state && q.principal <= poolMax ? "pool" : "vault");
    return {
      principal: q.principal, principalSol: toSol(q.principal), feeSol: toSol(q.principal - q.toBorrower), receivedSol: toSol(q.toBorrower),
      repaySol: toSol(q.principal), source, canFund: q.principal > 0n && q.principal <= (source === "pool" ? poolMax : vaultMax),
    };
  }

  /** This wallet's open loans (vault and pool), across every token. */
  async loans(): Promise<LoanInfo[]> {
    const b64 = getBase64Encoder();
    const r = await this.rpc.getProgramAccounts(B.FLOOR_PROGRAM, {
      encoding: "base64",
      filters: [{ dataSize: BigInt(B.LOAN_LEN) }, { memcmp: { offset: 34n, bytes: this.me as never, encoding: "base58" } }],
    }).send();
    const now = Date.now() / 1000;
    const out: LoanInfo[] = [];
    for (const a of r) {
      const d = b64.encode(a.account.data[0]) as Uint8Array;
      const pool = d[0] === 6;
      const l = pool ? B.decodePoolLoan(d) : B.decodeLoan(d);
      const [lender] = await this.fetcher([l.vault]);
      if (!lender) continue;
      const mint = pool ? B.decodePool(lender.data).mint : B.decodeVault(lender.data).mint;
      out.push({
        mint, source: pool ? "pool" : "vault", collateral: l.collateral.toString(), owedSol: toSol(l.principal),
        expiresAt: new Date(Number(l.expiresAt) * 1000).toISOString(), expired: Number(l.expiresAt) < now,
      });
    }
    return out;
  }

  /** Whole tokens of `mint` this wallet holds (not counting collateral locked in loans). */
  async balance(mint: string): Promise<number> {
    const r = await this.rpc.getTokenAccountsByOwner(this.me, { mint: address(mint) }, { encoding: "jsonParsed" }).send();
    let total = 0;
    for (const a of r.value) total += Number((a.account.data as any).parsed?.info?.tokenAmount?.uiAmount ?? 0);
    return total;
  }

  /** This wallet's SOL balance. */
  async solBalance(): Promise<number> {
    const { value } = await this.rpc.getBalance(this.me).send();
    return toSol(value);
  }

  // ---------- writes ----------
  /** Burn `amount` whole tokens for SOL at the floor, minus 2%. */
  async redeem(a: { mint: string; amount: string }) {
    const { v } = await this.view(a.mint);
    const amount = this.toBase(a.amount, v.mintInfo.decimals);
    if (amount <= 0n) throw new Error("Redeem amount must be above zero.");
    const { ixs } = await B.redeemIxs(v, { holder: this.me, amount });
    return { signature: await this.send(ixs) };
  }

  /** Lock `amount` whole tokens and borrow up to 90% of their floor value. `private` pays the SOL into a private balance. */
  async borrow(a: { mint: string; amount: string; days: number; source?: Source; private?: boolean }) {
    const { v, pv } = await this.view(a.mint);
    const quote = await this.quote({ mint: a.mint, amount: a.amount, source: a.source });
    if (!quote.canFund) throw new Error(`The ${quote.source} can't fund ${quote.principalSol} SOL right now. Try a smaller amount${quote.source === "pool" ? " or source: \"vault\"" : ""}.`);
    if (this.o.maxLoanSol !== undefined && quote.principalSol > this.o.maxLoanSol) {
      throw new Error(`Loan of ${quote.principalSol} SOL is above this agent's limit of ${this.o.maxLoanSol} SOL.`);
    }
    if (!Number.isInteger(a.days) || a.days < 1 || a.days > 30) throw new Error("days must be a whole number from 1 to 30");
    const collateral = this.toBase(a.amount, v.mintInfo.decimals);
    const termSecs = BigInt(a.days * 86_400);
    const { ixs } = quote.source === "pool"
      ? await B.poolBorrowIxs(v, pv, { borrower: this.me, collateral, termSecs })
      : await B.borrowIxs(v, { borrower: this.me, collateral, termSecs });
    const signature = a.private ? await this.sendPrivateLoan(ixs, toLamports(quote.receivedSol)) : await this.send(ixs);
    return { signature, source: quote.source, principalSol: quote.principalSol, receivedSol: quote.receivedSol, private: !!a.private };
  }

  /** Repay a loan in full and get every token back. With two open loans on one token, say which `source`. */
  async repay(a: { mint: string; source?: Source }) {
    const { v } = await this.view(a.mint);
    const source = await this.loanSource(v.mint, a.source);
    const ixs = source === "pool" ? await B.poolRepayIxs(v, { borrower: this.me }) : await B.repayIxs(v, { borrower: this.me });
    return { signature: await this.send(ixs), source };
  }

  /** Push a loan's expiry out to `days` from now (pays the 2% fee again). */
  async extend(a: { mint: string; days: number; source?: Source }) {
    const { v } = await this.view(a.mint);
    const source = await this.loanSource(v.mint, a.source);
    const termSecs = BigInt(a.days * 86_400);
    const ixs = source === "pool" ? await B.poolExtendIxs(v, { borrower: this.me, termSecs }) : await B.extendIxs(v, { borrower: this.me, termSecs });
    return { signature: await this.send(ixs), source };
  }

  /** Deposit SOL into a token's lending pool (opening it if needed). */
  async lend(a: { mint: string; sol: number }) {
    if (this.o.maxLendSol !== undefined && a.sol > this.o.maxLendSol) throw new Error(`Deposit of ${a.sol} SOL is above this agent's limit of ${this.o.maxLendSol} SOL.`);
    const { v, pv } = await this.view(a.mint);
    return { signature: await this.send(await B.poolDepositIxs(v, pv, { lender: this.me, lamports: toLamports(a.sol) })) };
  }

  /** Withdraw from a lending pool: `sol`, or everything withdrawable when omitted. */
  async withdraw(a: { mint: string; sol?: number }) {
    const { pv } = await this.view(a.mint);
    const pos = await B.loadPosition(this.fetcher, pv.pool, this.me);
    if (!pos || !pv.state) throw new Error("No lending position in this pool.");
    const stake = B.positionValue(pv, pos);
    const want = a.sol === undefined ? (stake < pv.available ? stake : pv.available) : toLamports(a.sol);
    const shares = want >= stake ? pos.shares : (want * pv.state.totalShares) / pv.value;
    if (shares === 0n) throw new Error("Nothing withdrawable right now: the pool's SOL is lent out.");
    return { signature: await this.send(await B.poolWithdrawIxs(pv, { lender: this.me, shares })), withdrawnSol: toSol(want) };
  }

  /** Lending position in a token's pool, valued now. */
  async position(mint: string) {
    const { pv } = await this.view(mint);
    const pos = await B.loadPosition(this.fetcher, pv.pool, this.me);
    return { shares: (pos?.shares ?? 0n).toString(), valueSol: toSol(B.positionValue(pv, pos)), poolAvailableSol: toSol(pv.available) };
  }

  // ---------- plumbing ----------
  /** Which loan to act on: the one asked for (must exist), or the only one open. */
  private async loanSource(mint: Address, want?: Source): Promise<Source> {
    const [vl, pl] = await Promise.all([B.loadLoan(this.fetcher, mint, this.me), B.loadPoolLoan(this.fetcher, mint, this.me)]);
    if (want === "vault" && !vl) throw new Error("No open vault loan on this token.");
    if (want === "pool" && !pl) throw new Error("No open pool loan on this token.");
    if (want) return want;
    if (vl && pl) throw new Error("This wallet has both a vault loan and a pool loan on this token: pass source.");
    if (!vl && !pl) throw new Error("No open loan on this token.");
    return pl ? "pool" : "vault";
  }

  private async send(ixs: Instruction[]): Promise<string> {
    const { value: bh } = await this.rpc.getLatestBlockhash({ commitment: "confirmed" }).send();
    const tx = await pipe(
      createTransactionMessage({ version: 0 }),
      (m) => setTransactionMessageFeePayerSigner(this.o.signer, m),
      (m) => setTransactionMessageLifetimeUsingBlockhash(bh, m),
      (m) => appendTransactionMessageInstructions(ixs, m),
      (m) => signTransactionMessageWithSigners(m),
    );
    return this.submit(tx);
  }

  private async submit(tx: Transaction): Promise<string> {
    const wire = getBase64EncodedWireTransaction(tx);
    let sig;
    try {
      sig = await this.rpc.sendTransaction(wire, { encoding: "base64", preflightCommitment: "confirmed" }).send();
    } catch (e) {
      throw new Error(await this.explain(wire, e));
    }
    for (let i = 0; i < 60; i++) {
      const { value } = await this.rpc.getSignatureStatuses([sig]).send();
      const st = value[0];
      if (st?.err) throw new Error(`Transaction failed: ${JSON.stringify(st.err, (_, x) => (typeof x === "bigint" ? x.toString() : x))}`);
      if (st?.confirmationStatus === "confirmed" || st?.confirmationStatus === "finalized") return sig;
      await new Promise((r) => setTimeout(r, 1000));
    }
    throw new Error(`Not confirmed after 60s: ${sig}`);
  }

  /** Turn a failed send into the program's own error name (e.g. DebtCapExceeded) using a simulation's logs. */
  private async explain(wire: ReturnType<typeof getBase64EncodedWireTransaction>, e: unknown): Promise<string> {
    try {
      const { value } = await this.rpc.simulateTransaction(wire, { encoding: "base64", sigVerify: false, replaceRecentBlockhash: true }).send();
      const logs = (value.logs ?? []).join(" | ");
      const m = logs.match(/custom program error: 0x([0-9a-f]+)/i);
      if (m) return `BATS program refused: ${B.ERRORS[parseInt(m[1], 16)] ?? `error ${parseInt(m[1], 16)}`}`;
      if (/insufficient (funds|lamports)/i.test(logs)) return "Not enough SOL in the wallet for this transaction (fees and account rent).";
      const last = value.logs?.filter((l) => /failed|error/i.test(l)).pop();
      if (last) return `Transaction failed: ${last}`;
    } catch { /* fall through */ }
    return `Transaction failed: ${String((e as Error)?.message ?? e)}`;
  }

  /** Borrow + deposit of the proceeds into the agent's Privacy Rings balance, in one transaction. */
  private async sendPrivateLoan(ixs: Instruction[], amount: bigint): Promise<string> {
    const { heliusApiKey: key, privateSeed: seed } = this.o;
    if (!key || !seed) throw new Error("Private loans need heliusApiKey and privateSeed in the agent options.");
    const spr = await import("@heliuslabs/spr");
    const { SignedTeePolicy } = await import("@heliuslabs/spr/client");
    const net = this.o.cluster === "mainnet" ? "mainnet" : "devnet";
    const base = `https://${net}.helius-rpc.com`;
    const client = await spr.createSprClient({
      solanaRpcUrl: `${base}/?api-key=${key}`, solanaRpcSubscriptionsUrl: `wss://${net}.helius-rpc.com/?api-key=${key}`,
      indexerUrl: `${base}/v1/spr`, proverUrl: `${base}/v1/spr?api-key=${key}`, apiKey: key,
      proverTee: SignedTeePolicy.forNetwork(net as never),
    } as never);
    const kp = spr.ShieldedKeypair.fromKeypair(spr.SigningKey.fromEd25519Bytes(seed as never));
    const reg = await spr.buildRegistrationTransaction({ client, owner: this.me, address: kp.shieldedAddress() } as never);
    if (reg) await this.submit(await signTransactionWithSigners([this.o.signer], reg as never));
    const tx = await spr.buildDepositTransaction({ client, feePayer: this.me, recipient: kp.shieldedAddress(), amount, setupInstructions: ixs } as never);
    return this.submit(await signTransactionWithSigners([this.o.signer], tx as never));
  }
}

/** Load a Solana CLI keypair file's 64 bytes into a signer (and the seed private loans need). */
export async function signerFromSecret(secret: Uint8Array): Promise<{ signer: KeyPairSigner; seed: Uint8Array }> {
  const { createKeyPairSignerFromBytes } = await import("@solana/kit");
  return { signer: await createKeyPairSignerFromBytes(secret), seed: secret.slice(0, 32) };
}

export const explorer = (sig: string, cluster: Cluster = "devnet") => `https://solscan.io/tx/${sig}${cluster === "devnet" ? "?cluster=devnet" : ""}`;

