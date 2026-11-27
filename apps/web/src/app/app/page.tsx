import { redirect } from "next/navigation";

/** The token list moved to /borrow; keep old /app links working. */
export default function AppHome() {
  redirect("/borrow");
}
