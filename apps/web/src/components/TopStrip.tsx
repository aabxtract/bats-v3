"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { IS_DEVNET } from "@/lib/env";

const MARKETING = ["/", "/docs"];

/** Landing + docs: "mainnet soon" call to action. Inside the app on devnet: a plain warning that tokens are test tokens. */
export function TopStrip() {
  const path = usePathname();
  if (MARKETING.includes(path)) {
    return (
      <div className="border-b-3 border-paper bg-acid py-1.5 text-center font-mono text-xs font-bold uppercase tracking-wider text-ink">
        Mainnet launch soon · the devnet is live now ·{" "}
        <Link href="/app" className="underline underline-offset-2">try it free</Link>
      </div>
    );
  }
  if (!IS_DEVNET) return null;
  return (
    <div className="stripe border-b-3 border-paper">
      <div className="mx-auto w-fit bg-ink px-3 py-1 font-mono text-xs font-bold uppercase tracking-wider text-acid">
        Devnet · test tokens, no real value · switch your wallet to devnet
      </div>
    </div>
  );
}
