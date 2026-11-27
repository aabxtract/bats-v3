"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { isAddress } from "@solana/kit";

export function MintSearch() {
  const [q, setQ] = useState("");
  const router = useRouter();
  const valid = isAddress(q.trim());
  return (
    <form
      className="flex max-w-2xl flex-col gap-3 sm:flex-row"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) router.push(`/t/${q.trim()}`);
      }}
    >
      <input className="input" placeholder="Token mint address" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Token mint address" />
      <button className="btn sm:w-auto sm:px-7" disabled={!valid}>Find →</button>
    </form>
  );
}
