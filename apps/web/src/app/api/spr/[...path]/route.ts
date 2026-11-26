// Proxy for Helius Solana Privacy Rings (/v1/spr): the browser SDK talks to us, we add the API key server-side,
// so the key never reaches visitors. Prover traffic is end-to-end encrypted to the attested enclave, so the proxy
// only relays bytes. The key comes from the RPC_URL secret (https://<net>.helius-rpc.com/?api-key=...).

const INDEXER_METHODS = new Set([
  "getEncryptedUtxosByTags", "getShieldedTransactionsByTags", "getShieldedTransactionsBySignature",
  "getShieldedTransactionsByNullifiers", "getMerkleProofs", "getNonInclusionProofs", "getUserRecords",
]);

function upstream(): { base: string; key: string } | null {
  try {
    const u = new URL(process.env.RPC_URL ?? "");
    const key = u.searchParams.get("api-key");
    if (!key || !u.hostname.endsWith("helius-rpc.com")) return null;
    return { base: `https://${u.hostname}/v1/spr`, key };
  } catch {
    return null;
  }
}

const hits = new Map<string, number[]>();
function allow(key: string, max: number, windowMs: number) {
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (recent.length >= max) return false;
  recent.push(now);
  hits.set(key, recent);
  return true;
}

async function relay(req: Request, ctx: RouteContext<"/api/spr/[...path]">) {
  const { path } = await ctx.params;
  // Indexer: /<method>. Prover: /prove/... and the attestation/policy routes under /v1/spr.
  const allowed = (path.length === 1 && INDEXER_METHODS.has(path[0])) || ["prove", "attestation", "proving-keys", "health"].includes(path[0]);
  if (!allowed) return Response.json({ error: "not proxied" }, { status: 404 });
  const up = upstream();
  if (!up) return Response.json({ error: "privacy endpoint not configured" }, { status: 503 });
  const ip = req.headers.get("cf-connecting-ip") ?? "local";
  if (!allow(ip, 300, 60_000)) return Response.json({ error: "rate limited" }, { status: 429 });

  const url = new URL(`${up.base}/${path.map(encodeURIComponent).join("/")}`);
  new URL(req.url).searchParams.forEach((v, k) => { if (k !== "api-key") url.searchParams.set(k, v); });
  url.searchParams.set("api-key", up.key);
  const headers = new Headers();
  for (const [k, v] of req.headers) {
    if (/^(content-type|accept|x-[a-z0-9-]+)$/i.test(k) && !/^x-forwarded|^x-real-ip/i.test(k)) headers.set(k, v);
  }
  const res = await fetch(url, {
    method: req.method,
    headers,
    body: req.method === "GET" || req.method === "HEAD" ? undefined : await req.arrayBuffer(),
  });
  const out = new Headers();
  for (const [k, v] of res.headers) if (/^(content-type|x-[a-z0-9-]+)$/i.test(k)) out.set(k, v);
  out.set("cache-control", "no-store");
  return new Response(res.body, { status: res.status, headers: out });
}

export const GET = relay;
export const POST = relay;
