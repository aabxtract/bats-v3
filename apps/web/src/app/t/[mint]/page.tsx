import { Suspense } from "react";
import { TokenView } from "@/components/TokenView";

export default function TokenPage({ params }: PageProps<"/t/[mint]">) {
  return (
    <Suspense fallback={<p className="pt-10 text-neutral-500">Loading…</p>}>
      <TokenView params={params} />
    </Suspense>
  );
}
