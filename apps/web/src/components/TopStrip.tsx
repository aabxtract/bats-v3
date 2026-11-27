"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { IS_DEVNET } from "@/lib/env";

const MARKETING = ["/", "/docs"];

/** Landing + docs: launch notice. Inside the app on devnet: a plain note that tokens are test tokens. */
export function TopStrip() {
  const path = usePathname();
  if (MARKETING.includes(path)) {
    return (
      <div className="bg-fg py-2 text-center text-xs font-medium text-white">
        <span className="mr-2 inline-block h-1.5 w-1.5 rounded-full bg-orange align-middle" />
        Mainnet launch soon. The devnet is live:{" "}
        <Link href="/app" className="font-semibold text-blue-glow underline underline-offset-2">try it free →</Link>
      </div>
    );
  }
  if (!IS_DEVNET) return null;
  return (
    <div className="border-b border-orange/20 bg-orange/10 py-1.5 text-center text-xs font-medium text-orange">
      Devnet: test tokens with no real value. Switch your wallet to devnet.
    </div>
  );
}
