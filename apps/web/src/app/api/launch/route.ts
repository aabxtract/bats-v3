import bs58 from "bs58";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { buildLaunchTransaction, validateLaunch } from "@bats/launch";
import { kv, type TokenMetadata } from "@/lib/kv";

function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing required env var: ${name}`);
  return v;
}

// Small per-instance limit: building a launch costs us RPC calls.
const hits = new Map<string, number[]>();
function allow(key: string, max: number, windowMs: number) {
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (recent.length >= max) return false;
  recent.push(now);
  hits.set(key, recent);
  return true;
}

const bad = (status: number, error: string, problems?: string[]) => Response.json({ error, problems }, { status });

/**
 * Builds the one-transaction launch (DBC pool + floor vault), signed by the new mint and the launch authority.
 * The creator's wallet signs last and sends it. The launch authority can only create launchpad vaults; it can't move funds.
 */
export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  let creator: PublicKey;
  try {
    creator = new PublicKey(String(body.creator));
  } catch {
    return bad(400, "creator is not a valid address");
  }
  // cf-connecting-ip is set by Cloudflare and can't be spoofed; x-forwarded-for can be sent by the caller.
  const ip = req.headers.get("cf-connecting-ip") ?? "local";
  if (!allow(`ip:${ip}`, 10, 3_600_000) || !allow(`c:${creator.toBase58()}`, 5, 86_400_000)) return bad(429, "Launch limit reached; try again later");

  const name = String(body.name ?? "").trim();
  const symbol = String(body.symbol ?? "").trim().toUpperCase();
  const floorBps = Number(body.floorBps);
  const image = String(body.image ?? "").trim();
  if (image && !/^https:\/\/\S{1,300}$/.test(image)) return bad(400, "image must be an https URL");
  const description = String(body.description ?? "").trim().slice(0, 500);

  const site = requireEnv("PUBLIC_SITE_URL").replace(/\/$/, "");
  const mint = Keypair.generate();
  // Metadata JSON is stored under the new mint; the on-chain URI stays short and fixed.
  const uri = `${site}/api/metadata/${mint.publicKey.toBase58()}`;
  const problems = validateLaunch({ name, symbol, uri, floorBps });
  if (problems.length) return bad(400, "Some settings are invalid", problems);
  const store = kv();
  if (!store) return bad(503, "metadata storage unavailable");
  const meta: TokenMetadata = {
    name, symbol, image,
    description: description || `$${symbol} launched on BATS with a SOL floor from its first trade.`,
  };
  await store.put(`meta:${mint.publicKey.toBase58()}`, JSON.stringify(meta));

  const launch = await buildLaunchTransaction({
    connection: new Connection(requireEnv("RPC_URL"), "confirmed"),
    config: new PublicKey(requireEnv("DBC_CONFIG")),
    creator, mint, name, symbol, uri, floorBps,
    launchAuthority: Keypair.fromSecretKey(bs58.decode(requireEnv("LAUNCH_AUTHORITY_KEY"))),
  });
  return Response.json({
    mint: launch.mint.toBase58(),
    pool: launch.pool.toBase58(),
    transaction: Buffer.from(launch.tx.serialize()).toString("base64"),
  });
}
