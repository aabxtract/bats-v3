// Optional read API from apps/indexer. Without NEXT_PUBLIC_INDEXER_URL the app falls back to reading the chain.
export const INDEXER_URL = process.env.NEXT_PUBLIC_INDEXER_URL || null;

async function get<T>(path: string): Promise<T | null> {
  if (!INDEXER_URL) return null;
  try {
    const r = await fetch(`${INDEXER_URL}${path}`);
    return r.ok ? ((await r.json()) as T) : null;
  } catch {
    return null;
  }
}

export interface LedgerRow {
  id: number; at: string; job: string; mint: string | null; creator: string | null; fee: string | null;
  to_floor: string | null; creator_held: string | null; paid: string | null; burned: string | null; sig: string; note: string | null;
}
export interface EventRow { sig: string; slot: number; block_time: number | null; kind: string; mint: string | null; wallet: string | null; amount: string | null; ok: number }
export interface HistoryRow { slot: number; block_time: number | null; backing: string; supply: string; floor_per_token: number }

export const ledger = () => get<LedgerRow[]>("/ledger?limit=200");
export const events = (limit = 100) => get<EventRow[]>(`/events?limit=${limit}`);
export const vaultDetail = (mint: string) => get<{ history: HistoryRow[]; events: EventRow[] }>(`/vaults/${mint}`);
export const creator = (wallet: string) => get<{ owedLamports: string }>(`/creators/${wallet}`);
