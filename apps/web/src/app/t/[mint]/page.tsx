import { Suspense } from "react";
import { TokenView } from "@/components/TokenView";

export default function TokenPage({ params }: PageProps<"/t/[mint]">) {
  return (
    <Suspense fallback={<p className="pt-10 text-subtle">Loading…</p>}>
      <TokenView params={params} />
    </Suspense>
  );
}
