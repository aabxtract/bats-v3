// Devnet points: the message a wallet signs to join (must match @bats/db pointsJoinMessage) and the rules
// shown on the page (mirror of @bats/db ACTION_POINTS / DAILY_CAP / ACTIVE_DAY_POINTS / REFERRAL_BPS).
export function pointsJoinMessage(wallet: string, ref: string | null, ts: number): string {
  return `Join BATS devnet points
wallet: ${wallet}
referral: ${ref ?? "none"}
time: ${ts}`;
}

export const RULES: [string, number][] = [
  ["Launch a token", 150],
  ["Attach a floor to a token", 75],
  ["Repay a loan", 60],
  ["Borrow", 50],
  ["Open a lending pool", 50],
  ["Lend into a pool", 40],
  ["Back a floor", 30],
  ["Extend a loan", 20],
  ["Redeem at the floor", 20],
  ["Withdraw from a pool", 10],
];
export const DAILY_CAP = 3;
export const ACTIVE_DAY_POINTS = 20;
export const REFERRAL_PCT = 10;

const REF_KEY = "bats_ref";
export function rememberRef(ref: string | null) {
  if (ref && /^[A-Z0-9]{4,12}$/i.test(ref)) localStorage.setItem(REF_KEY, ref.toUpperCase());
}
export const savedRef = () => (typeof localStorage === "undefined" ? null : localStorage.getItem(REF_KEY));

export interface PointsMe {
  wallet: string; joined: boolean; linked?: boolean; telegram?: string | null; refCode?: string; bot: string;
  referrals?: number; participants?: number; rank?: number | null; total?: number;
  breakdown?: { actions: number; quests: number; days: number; referral: number };
  questsDone?: string[]; quests: { id: string; title: string; points: number }[];
}
export interface BoardRow { rank: number; wallet: string; total: number }
