import { kv } from "@/lib/kv";

const MAX_BYTES = 1_000_000;

/** Image type from the file's first bytes (never trust the declared type; SVG is refused: it can carry scripts). */
function sniff(b: Uint8Array): string | null {
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38) return "image/gif";
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return "image/webp";
  return null;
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

/** Upload a token image (multipart field "file"). Content-addressed: the id is the SHA-256 of the bytes. */
export async function POST(req: Request) {
  const store = kv();
  if (!store) return Response.json({ error: "image storage unavailable" }, { status: 503 });
  const ip = req.headers.get("cf-connecting-ip") ?? req.headers.get("x-forwarded-for") ?? "local";
  if (!allow(ip, 20, 3_600_000)) return Response.json({ error: "Too many uploads; try again later" }, { status: 429 });
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof Blob)) return Response.json({ error: "send the image as form field 'file'" }, { status: 400 });
  if (file.size > MAX_BYTES) return Response.json({ error: "image must be 1 MB or smaller" }, { status: 413 });
  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = sniff(bytes);
  if (!type) return Response.json({ error: "use a PNG, JPEG, GIF or WebP image" }, { status: 415 });
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  const id = Array.from(digest.slice(0, 16), (x) => x.toString(16).padStart(2, "0")).join("");
  await store.put(`img:${id}`, bytes.buffer as ArrayBuffer, { metadata: { type } });
  const site = (process.env.PUBLIC_SITE_URL ?? new URL(req.url).origin).replace(/\/$/, "");
  return Response.json({ url: `${site}/api/image/${id}` });
}
