// Cloudflare KV for launch images and token metadata (binding BATS_KV, see wrangler.jsonc).
import { getCloudflareContext } from "@opennextjs/cloudflare";

export interface KvLike {
  get(key: string, type: "arrayBuffer"): Promise<ArrayBuffer | null>;
  get(key: string, type: "json"): Promise<unknown>;
  getWithMetadata<M>(key: string, type: "arrayBuffer"): Promise<{ value: ArrayBuffer | null; metadata: M | null }>;
  put(key: string, value: ArrayBuffer | string, opts?: { metadata?: unknown }): Promise<void>;
}

/** The KV binding, or null outside Cloudflare (plain `next dev`). */
export function kv(): KvLike | null {
  try {
    const env = getCloudflareContext().env as unknown as { BATS_KV?: KvLike };
    return env.BATS_KV ?? null;
  } catch {
    return null;
  }
}

export interface TokenMetadata { name: string; symbol: string; description: string; image: string }
