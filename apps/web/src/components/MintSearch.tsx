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
      className="flex gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) router.push(`/t/${q.trim()}`);
      }}
    >
      <input className="input" placeholder="Paste any token mint address" value={q} onChange={(e) => setQ(e.target.value)} />
      <button className="btn w-auto px-6" disabled={!valid}>
        Go
      </button>
    </form>
  );
}
