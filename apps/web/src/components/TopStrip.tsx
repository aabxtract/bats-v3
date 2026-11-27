"use client";
import { usePathname } from "next/navigation";
import { IS_DEVNET } from "@/lib/env";

const MARKETING = ["/", "/docs"];

/** Inside the app on devnet: a quiet note that tokens are test tokens. Marketing pages carry no strip. */
export function TopStrip() {
  const path = usePathname();
  if (MARKETING.includes(path) || !IS_DEVNET) return null;
  return (
    <div className="bg-panel py-2 text-center text-xs text-muted shadow-[inset_0_-1px_0_rgb(65_58_48/0.06)]">
      <span className="mr-2 inline-block h-1.5 w-1.5 rounded-full bg-orange align-middle" />
      Devnet. Test tokens with no real value; switch your wallet to devnet.
    </div>
  );
}
