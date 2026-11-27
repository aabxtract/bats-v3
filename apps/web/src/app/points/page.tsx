import type { Metadata } from "next";
import { PointsView } from "@/components/PointsView";

export const metadata: Metadata = {
  title: "Devnet points",
  description: "Test BATS on devnet and earn points toward $BATS rewards at mainnet launch.",
};

export default function PointsPage() {
  return <PointsView />;
}
