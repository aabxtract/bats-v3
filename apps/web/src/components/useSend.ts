"use client";
import { useCallback } from "react";
import { useWalletAccountTransactionSendingSigner } from "@solana/react";
import type { UiWalletAccount } from "@wallet-standard/react";
import {
  appendTransactionMessageInstructions, compressTransactionMessageUsingAddressLookupTables, createTransactionMessage,
  getBase58Decoder, pipe, setTransactionMessageFeePayerSigner, setTransactionMessageLifetimeUsingBlockhash,
  signAndSendTransactionMessageWithSigners, type Address, type Instruction,
} from "@solana/kit";
import { ERRORS } from "@bats/sdk";
import { CHAIN } from "@/lib/env";
import { rpc } from "@/lib/solana";

export interface SendOptions {
  /** Address lookup tables (e.g. from Jupiter) to fit large transactions. */
  lookupTables?: Record<Address, Address[]>;
}

/** Returns send(ixs, opts) -> signature, signed by the connected wallet. */
export function useSend(account: UiWalletAccount) {
  const signer = useWalletAccountTransactionSendingSigner(account, CHAIN);
  return useCallback(
    async (ixs: Instruction[], opts: SendOptions = {}) => {
      const { value: bh } = await rpc.getLatestBlockhash().send();
      const base = pipe(
        createTransactionMessage({ version: 0 }),
        (m) => setTransactionMessageFeePayerSigner(signer, m),
        (m) => setTransactionMessageLifetimeUsingBlockhash(bh, m),
        (m) => appendTransactionMessageInstructions(ixs, m),
      );
      const msg = opts.lookupTables && Object.keys(opts.lookupTables).length
        ? compressTransactionMessageUsingAddressLookupTables(base, opts.lookupTables)
        : base;
      try {
        const sig = await signAndSendTransactionMessageWithSigners(msg);
        return getBase58Decoder().decode(sig);
      } catch (e) {
        const m = String((e as Error)?.message ?? e).match(/custom program error: 0x([0-9a-f]+)/i);
        if (m) throw new Error(ERRORS[parseInt(m[1], 16)] ?? `program error ${m[1]}`);
        throw e;
      }
    },
    [signer],
  );
}
