"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { isAddress } from "@solana/kit";

export function MintSearch({ placeholder = "Paste any Solana token's mint address" }: { placeholder?: string }) {
  const [q, setQ] = useState("");
  const router = useRouter();
  const valid = isAddress(q.trim());
  return (
    <form
      className="flex w-full max-w-2xl items-center gap-2 rounded-full border border-line bg-white p-1.5 pl-6 shadow-[0_12px_40px_-24px_rgb(40_35_55/0.35)] transition-shadow focus-within:border-[#b9b8b0] focus-within:shadow-[0_0_0_4px_rgb(31_91_255/0.08)]"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) router.push(`/t/${q.trim()}`);
      }}
    >
      <input className="min-w-0 flex-1 bg-transparent py-2.5 text-[16px] outline-none placeholder:text-subtle" placeholder={placeholder} value={q}
        onChange={(e) => setQ(e.target.value)} aria-label="Token mint address" />
      <button className="btn btn-auto h-11 min-h-0 shrink-0 px-6" disabled={!valid}>Open</button>
    </form>
  );
}
