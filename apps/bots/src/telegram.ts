// Telegram bot for BATS. It never holds keys or funds: every action is a link that opens a prefilled
// transaction on the site, signed in the user's own wallet. Pure handler + a thin Bot API client,
// so it runs in the Cloudflare Worker (webhook) and is unit-tested without Telegram.
import * as D from "@bats/db";

export const COMMANDS = [
  { command: "floor", description: "A token's floor: /floor TICKER" },
  { command: "back", description: "Back a token with SOL: /back TICKER 2" },
  { command: "borrow", description: "Borrow against a token: /borrow TICKER" },
  { command: "launch", description: "Launch a token with a floor: /launch TICKER Name" },
  { command: "claim", description: "Creator earnings" },
  { command: "points", description: "Your devnet points and rank" },
  { command: "help", description: "What I can do" },
];

const HELP = [
  "<b>BATS</b> gives any Solana token a SOL floor. Holders can redeem at the floor or borrow against it, with no liquidations.",
  "I never hold your funds or keys: I send links, you sign in your own wallet.",
  "",
  "/floor TICKER: floor, backing and loans",
  "/back TICKER 2: send 2 SOL to the floor",
  "/borrow TICKER: borrow up to 90% of floor value",
  "/launch TICKER Name: launch a token with a floor from its first trade",
  "/claim: creator earnings",
  "/points: your devnet points and rank",
].join("\n");

export const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** "/back@BatsBot $LAZY 2" -> { cmd: "back", args: ["$LAZY", "2"] } */
export function parseCommand(text: string | undefined): { cmd: string; args: string[] } | null {
  if (!text?.startsWith("/")) return null;
  const [head, ...args] = text.trim().split(/\s+/);
  const cmd = head.slice(1).split("@")[0].toLowerCase();
  return cmd ? { cmd, args } : null;
}

const TICKER = /^\$?([A-Za-z0-9]{1,10})$/;
const MINT = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

interface VaultRow { mint: string; symbol: string | null; name: string | null; backing: string; debt: string; floor_per_token: number; floor_bps: number; creator: string | null }

export async function findVault(db: D.Db, q: string): Promise<VaultRow | null> {
  if (MINT.test(q)) return (await D.getVault(db, q)) as VaultRow | null;
  const t = q.match(TICKER)?.[1]?.toUpperCase();
  return t ? ((await db.first("SELECT * FROM vaults WHERE UPPER(symbol) = ? ORDER BY CAST(backing AS INTEGER) DESC LIMIT 1", t)) as VaultRow | null) : null;
}

const sol = (l: string | bigint) => (Number(l) / 1e9).toLocaleString("en-US", { maximumFractionDigits: 4 });
const label = (v: VaultRow) => (v.symbol ? `$${esc(v.symbol)}` : `${v.mint.slice(0, 4)}…${v.mint.slice(-4)}`);

export interface BotCtx {
  db: D.Db;
  site: string;
  /** Devnet points campaign start (unix seconds); unset = points off. */
  pointsStart?: number;
}
export interface TgUser { id: number; is_bot?: boolean; username?: string }

const LINK_FAIL: Record<string, string> = {
  unknown_code: "That link has expired or is wrong. Open it again from the Points page on the site.",
  wallet_linked: "That wallet is already linked to a different Telegram account.",
  telegram_linked: "Your Telegram account is already linked to another wallet. One wallet per Telegram account.",
};

/** Reply text (HTML) for a message, or null to stay quiet. */
export async function handle(ctx: BotCtx, text: string | undefined, from?: TgUser): Promise<string | null> {
  const p = parseCommand(text);
  if (!p) return null;
  const { cmd, args } = p;
  const site = ctx.site.replace(/\/$/, "");

  // Points: "/start link_CODE" comes from the site's "Link Telegram" button.
  if (cmd === "start" && args[0]?.startsWith("link_")) {
    if (ctx.pointsStart === undefined) return "Points aren't running right now.";
    if (!from || from.is_bot) return null;
    const r = await D.linkTelegram(ctx.db, args[0].slice(5), from.id, from.username ?? null, Math.floor(Date.now() / 1000));
    if (!r.ok) return LINK_FAIL[r.reason];
    return `Linked to wallet <code>${r.wallet}</code>. Your devnet actions now earn points.\nTrack them: ${site}/points\nCheck any time with /points.`;
  }
  if (cmd === "points") {
    if (ctx.pointsStart === undefined) return "Points aren't running right now.";
    const me = from ? await D.participantByTelegram(ctx.db, from.id) : null;
    if (!me) return `Join the devnet points campaign on the site, then link this Telegram account: ${site}/points`;
    const board = await D.leaderboard(ctx.db, ctx.pointsStart);
    const i = board.findIndex((x) => x.wallet === me.wallet);
    const sc = board[i];
    return [
      `<b>${(sc?.total ?? 0).toLocaleString("en-US")} points</b>${i >= 0 ? ` · rank #${i + 1} of ${board.length}` : ""}`,
      `Wallet <code>${me.wallet.slice(0, 4)}…${me.wallet.slice(-4)}</code>`,
      `Invite friends: ${site}/points?ref=${me.ref_code}`,
    ].join("\n");
  }
  const notFound = (q: string) =>
    `No BATS floor for <b>${esc(q)}</b> yet. Anyone can attach one: ${site}/` + (MINT.test(q) ? `t/${q}` : "");

  if (cmd === "start" || cmd === "help") return HELP;

  if (cmd === "floor") {
    if (!args[0]) return "Usage: /floor TICKER (or a mint address)";
    const v = await findVault(ctx.db, args[0]);
    if (!v) return notFound(args[0]);
    return [
      `<b>${label(v)}</b>${v.name ? ` · ${esc(v.name)}` : ""}`,
      `Floor: <b>${v.floor_per_token.toPrecision(4)} SOL</b> per token`,
      `Backing: ${sol(v.backing)} SOL · on loan: ${sol(v.debt)} SOL`,
      v.floor_bps ? `Launchpad: ${v.floor_bps / 100}% of trading fees go to the floor` : "Attached floor",
      `${site}/t/${v.mint}`,
    ].join("\n");
  }

  if (cmd === "back") {
    const [q, amt] = args;
    if (!q) return "Usage: /back TICKER 2  (amount in SOL)";
    const v = await findVault(ctx.db, q);
    if (!v) return notFound(q);
    const n = Number(amt ?? "");
    const amount = Number.isFinite(n) && n > 0 && n <= 1_000 ? `&amount=${n}` : "";
    return `Back ${label(v)} with SOL. It can never be withdrawn; it raises the floor for every holder.\n${site}/t/${v.mint}?action=back${amount}`;
  }

  if (cmd === "borrow") {
    if (!args[0]) return "Usage: /borrow TICKER";
    const v = await findVault(ctx.db, args[0]);
    if (!v) return notFound(args[0]);
    return `Borrow up to 90% of the floor value of your ${label(v)}, minus 2%. No interest, no liquidation.\n${site}/t/${v.mint}?action=borrow`;
  }

  if (cmd === "launch") {
    const t = args[0]?.match(TICKER)?.[1]?.toUpperCase();
    if (!t) return "Usage: /launch TICKER Name";
    const name = args.slice(1).join(" ").slice(0, 32);
    const q = new URLSearchParams({ symbol: t, ...(name ? { name } : {}) });
    return `Launch $${esc(t)} with a SOL floor from its first trade:\n${site}/launch?${q}`;
  }

  if (cmd === "claim") return `Creator earnings and payouts: ${site}/creator`;

  return null;
}

// ---------- Bot API ----------
export async function tg(token: string, method: string, body: unknown) {
  const r = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  });
  const j = (await r.json()) as { ok: boolean; description?: string; result?: unknown };
  if (!j.ok) throw new Error(`telegram ${method}: ${j.description}`);
  return j.result;
}

/** Handle one webhook update; always resolves (Telegram retries on non-200). */
export async function onUpdate(ctx: BotCtx & { token: string }, update: { message?: { chat: { id: number }; text?: string; message_id: number; from?: TgUser } }) {
  const m = update.message;
  if (!m) return;
  const reply = await handle(ctx, m.text, m.from).catch((e) => `Something went wrong: ${esc((e as Error).message)}`);
  if (reply) await tg(ctx.token, "sendMessage", { chat_id: m.chat.id, text: reply, parse_mode: "HTML", reply_to_message_id: m.message_id, link_preview_options: { is_disabled: true } });
}
