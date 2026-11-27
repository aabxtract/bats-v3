// Pure decoding of floor-program instructions into events. No network, so it's unit-tested directly.
import { FLOOR_PROGRAM } from "@bats/sdk";
import bs58 from "bs58";

export interface RawIx { programId: string; accounts: string[]; data: Uint8Array }

export type Kind =
  | "init_config" | "attach" | "launch" | "back" | "redeem" | "borrow" | "repay" | "extend" | "settle"
  | "set_creator" | "set_config" | "set_admin"
  | "pool_init" | "lend" | "unlend" | "pool_borrow" | "pool_repay" | "pool_settle" | "pool_extend";

export interface ParsedEvent {
  kind: Kind;
  /** The token mint when the instruction names it directly. */
  mint: string | null;
  /** The vault when only the vault is named (deposit, extend, set_creator); resolve to a mint via the DB/chain. */
  vault: string | null;
  /** The lending pool when only the pool is named (lend, unlend); its account holds the mint. */
  pool: string | null;
  wallet: string | null;
  amount: bigint | null;
  termSecs: number | null;
}

const u64 = (d: Uint8Array, at: number) => (d.length >= at + 8 ? new DataView(d.buffer, d.byteOffset).getBigUint64(at, true) : null);
const i64 = (d: Uint8Array, at: number) => (d.length >= at + 8 ? Number(new DataView(d.buffer, d.byteOffset).getBigInt64(at, true)) : null);
const u16 = (d: Uint8Array, at: number) => (d.length >= at + 2 ? d[at] | (d[at + 1] << 8) : null);

export function parseFloorIx(ix: RawIx): ParsedEvent | null {
  if (ix.programId !== FLOOR_PROGRAM || ix.data.length === 0) return null;
  const a = ix.accounts;
  const d = ix.data;
  const ev = (kind: Kind, p: Partial<ParsedEvent>): ParsedEvent => ({ kind, mint: null, vault: null, pool: null, wallet: null, amount: null, termSecs: null, ...p });
  switch (d[0]) {
    case 0: return ev("init_config", { wallet: a[0] });
    case 1: {
      const floorBps = u16(d, 1) ?? 0;
      return ev(floorBps > 0 ? "launch" : "attach", { mint: a[3], vault: a[2], wallet: a[0], amount: BigInt(floorBps) });
    }
    case 2: return ev("back", { vault: a[2], wallet: a[0], amount: u64(d, 1) });
    case 3: return ev("redeem", { mint: a[2], vault: a[3], wallet: a[0], amount: u64(d, 1) });
    case 4: return ev("borrow", { mint: a[3], vault: a[4], wallet: a[0], amount: u64(d, 1), termSecs: i64(d, 9) });
    case 5: return ev("repay", { mint: a[3], vault: a[4], wallet: a[0] });
    case 6: return ev("extend", { vault: a[1], wallet: a[0], termSecs: i64(d, 1) });
    case 7: return ev("settle", { mint: a[4], vault: a[1], wallet: a[5] });
    case 8: return ev("set_creator", { vault: a[2], wallet: d.length >= 33 ? bs58.encode(d.subarray(1, 33)) : null });
    case 9: return ev("set_config", { wallet: a[0] });
    case 10: return ev("set_admin", { wallet: a[0] });
    case 11: return ev("pool_init", { mint: a[3], vault: a[1], pool: a[2], wallet: a[0] });
    case 12: return ev("lend", { pool: a[2], wallet: a[0], amount: u64(d, 1) });
    case 13: return ev("unlend", { pool: a[1], wallet: a[0], amount: u64(d, 1) }); // amount = shares burned
    case 14: return ev("pool_borrow", { mint: a[3], vault: a[4], pool: a[5], wallet: a[0], amount: u64(d, 1), termSecs: i64(d, 9) });
    case 15: return ev("pool_repay", { mint: a[3], pool: a[4], wallet: a[0] });
    case 16: return ev("pool_settle", { mint: a[5], vault: a[1], pool: a[2], wallet: a[6] });
    case 17: return ev("pool_extend", { vault: a[1], pool: a[2], wallet: a[0], termSecs: i64(d, 1) });
    default: return null;
  }
}
