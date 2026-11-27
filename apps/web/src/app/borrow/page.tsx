import type { Metadata } from "next";
import { VaultList } from "@/components/VaultList";

export const metadata: Metadata = { title: "Borrow" };

export default function BorrowPage() {
  return (
    <div className="pb-10 pt-8 md:pt-12">
      <VaultList />
    </div>
  );
}
