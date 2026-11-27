# BATS v3 — mainnet checklist and runbook

Status as of 2026-11-26. The program is **unaudited**, so mainnet starts with a 25 SOL backing cap per vault.
Every script refuses mainnet unless you pass `--mainnet` (`scripts/cluster.ts` checks the RPC's genesis hash).

## 1. Checklist (from the build guide)

### Devnet tests

| Item | Status | Where verified |
| --- | --- | --- |
| Attach SPL token and Token-2022 (metadata) | Done | LiteSVM; devnet (SPL) |
| Attach refuses live mint/freeze authority, permanent delegate, transfer fee, transfer hook | Done | LiteSVM |
| Deposit then redeem: 98% payout, 0.5% treasury, floor up | Done | LiteSVM; devnet |
| Borrow: escrow, 90% LTV minus 2%, debt up | Done | LiteSVM; devnet |
| Borrow fails over 50% debt cap, bad term, second loan | Done | LiteSVM |
| Repay before and after expiry | Done | LiteSVM (both); devnet (before) |
| Extend before expiry; fails after | Done | LiteSVM; devnet (before) |
| Settle: fails before expiry; burns after; floor up | LiteSVM done; **devnet pending** | The private-test loan on `BTWO` expires 2026-11-27 13:41 UTC; the Cloudflare keeper should settle it on its own. Check `/ledger`. |
| Wrong vault/mint/token program/treasury/creator/escrow rejected | Done | LiteSVM |
| Pause blocks deposit, borrow, attach; redeem, repay, settle still work | Done | LiteSVM |
| Launchpad vault needs the launch authority and records the creator | Done | LiteSVM; devnet |
| Private loan: borrow + ring deposit in one tx | Done | devnet tx `5EQD…ChrY` |
| Private backing: ring withdrawal to a vault PDA | Done | devnet tx `5QuM…8VjB`: 0.01 SOL from a private balance straight into the `BTWO` vault (SDK `@heliuslabs/spr` 0.9.0-alpha via `https://devnet.helius-rpc.com/v1/spr`) |

### Keys and access

| Item | Status |
| --- | --- |
| Squads multisig created (members + threshold) | **You**: create at app.squads.so, send me the multisig and vault addresses |
| Upgrade authority on Squads | Runbook step 6 |
| Config admin on Squads; treasury = Squads vault | Runbook steps 4 + 6 |
| Keeper key only in env (Worker secret) | Ready (key generated, not yet uploaded) |
| Fee router on a Squads spending limit | **Not possible as written.** Meteora requires the fee claimer to sign each claim, so the keeper stays a hot key. Mitigation: low balance, automatic creator payouts, public ledger, rotate if leaked |
| Pre-commit key guard | Done (`.githooks/pre-commit`, `core.hooksPath`) |

### Launch day

| Item | Status |
| --- | --- |
| Program deployed; `declare_id!` matches | Ready: same program ID as devnet (`DX4BjWYzK8mthqrsGSvvfiSGoZFweinEPQC23ykYQqe2`), so no code changes |
| `init_config` with treasury, 25 SOL cap, launch authority | Runbook step 4 |
| 3–5 existing tokens attached, communities told first | **You**: choose the tokens (mint and freeze authority must be revoked) |
| $BATS launched through the launchpad | Runbook step 8 |
| Public ledger page live | Ready (`/ledger` on the mainnet site) |
| Posts (what a floor is, how to borrow, comparison) | **You** (only claims you have checked) |

## 2. Keys (WSL only: `~/bats-keys/mainnet/`)

| Role | Address | Needs SOL |
| --- | --- | --- |
| deployer (temporary upgrade authority) | `5Q6d5nKKiYij7zotMLQ2gNS5KGq7XxrWeXEXZW2tXzwD`, or replace `mainnet/deployer.json` with your own funded keypair | ~1.0 SOL (0.465 SOL rent stays locked in the 91 KB program; a same-size deploy buffer is refunded) |
| keeper = DBC fee claimer + fee router | `G3jT8bgbj46iprJpMsPY8dZ7v7uV5vYJTMGv1FwVPM5G` | ~0.1 SOL (DBC config + transaction fees) |
| launch authority (web server, signs launchpad vaults) | `2zTrsTGTpydjKj7fy76HYXKsfRbrkBnCsgEiwoocokqa` | none |
| program | `DX4BjWYzK8mthqrsGSvvfiSGoZFweinEPQC23ykYQqe2` (`~/bats-keys/bats_floor_v2-keypair.json`) | none |

**Back up `~/bats-keys/` offline now** (USB drive or password manager). These files exist only inside the WSL disk.
`scripts/mainnet-keys.sh` prints the public keys and never overwrites existing keys.

## 3. Runbook

Run from the repo root in WSL. `M=--mainnet`. `RPC_URL` must be a Helius **mainnet** URL.

1. **Review the program code.** At minimum, have a second person read `programs/floor/src/lib.rs`. Ideally get an audit.
2. **Build and test the program.** `pnpm build:program && pnpm test:program && pnpm --filter @bats/sdk test`
3. **Deploy the program** with the deployer key:
   `solana program deploy ~/bats-deploy/bats_floor.so --program-id ~/bats-keys/bats_floor_v2-keypair.json --keypair ~/bats-keys/mainnet/deployer.json --url $RPC_URL --with-compute-unit-price 100000 --max-sign-attempts 100 --use-rpc`
4. **Initialize the config.** Only the upgrade authority can do this, so run it right after the deploy:
   `SOLANA_KEYPAIR=~/bats-keys/mainnet/deployer.json node scripts/bats.ts init-config <SQUADS_VAULT> 25 2zTrsTGTpydjKj7fy76HYXKsfRbrkBnCsgEiwoocokqa $M`
5. **Create the launchpad DBC config** with the keeper as fee claimer. The curve is the standard pump.fun-style one: 28 → 410 SOL market cap, graduating after ~85 SOL raised, with a 1% fee (`DEFAULT_CONFIG` in `packages/launch`):
   `SOLANA_KEYPAIR=~/bats-keys/mainnet/keeper.json node scripts/launchpad.ts config $M` → put the printed address in both `wrangler.jsonc` files (`env.mainnet.vars.DBC_CONFIG`).
6. **Hand control to Squads:**
   - `SOLANA_KEYPAIR=~/bats-keys/mainnet/deployer.json node scripts/bats.ts set-admin <SQUADS_VAULT> $M`
   - `solana program set-upgrade-authority DX4BjWYzK8mthqrsGSvvfiSGoZFweinEPQC23ykYQqe2 --new-upgrade-authority <SQUADS_VAULT> --skip-new-upgrade-authority-signer-check --keypair ~/bats-keys/mainnet/deployer.json --url $RPC_URL`
   - Check with `solana program show DX4B…` (authority = Squads) and `node scripts/bats.ts show <any vault mint> $M` (admin = Squads).
7. **Domain first.** `usebats.xyz` must be live on the mainnet site *before the first launch*: every token's metadata URI (`https://usebats.xyz/api/metadata/<mint>`) is written on-chain and can never change. Devnet already lives only on `devnet.usebats.xyz` / `devnet-api.usebats.xyz`. Until mainnet, `usebats.xyz` + `www` are held by the `bats-home` placeholder worker (`workers/home`, a redirect to devnet). The mainnet workflow attaches them to `bats-web-mainnet` (its `env.mainnet.routes`) and then deletes `bats-home`; `api.usebats.xyz` goes to `bats-mainnet`.
8. **Deploy the mainnet worker and site:**
   - Set the secrets with `--env mainnet`. Worker: `RPC_URL`, `KEEPER_KEY`, `HELIUS_WEBHOOK_SECRET`, `TELEGRAM_*`. Site: `RPC_URL`, `LAUNCH_AUTHORITY_KEY`.
   - Set the repo variable `MAINNET_PUBLIC_RPC_URL` to a Helius key restricted to the site's domain.
   - Run the **Deploy MAINNET (manual)** workflow from the Actions tab and type `mainnet`.
   - Create a Helius mainnet webhook (type `raw`) for the program, pointing at `https://api.usebats.xyz/webhooks/helius`.
   - Telegram: create a separate mainnet bot, or move `@BATSpad_bot` once devnet is retired.
9. **Attach 3–5 tokens and launch $BATS:**
   - Attach each token: `node scripts/bats.ts attach <mint> $M`.
   - Launch $BATS from the site's `/launch` page with your own wallet, so you are recorded as its creator.
10. **Watch the first day.** Check `/ledger`, `/health` and the worker logs (`wrangler tail bats-mainnet`). Raise the 25 SOL cap only in steps, through a Squads proposal (`set_config`).

## 4. Known risks to say plainly

- The program is unaudited. The per-vault backing cap limits losses if a bug exists.
- Floors on 1B-supply tokens start very small. Market the floor-to-price ratio and how it grows.
- Launchpad fee routing trusts the keeper, a hot key. The public ledger and automatic payouts are the check on that.
- If the launch-authority key leaks, an attacker can claim the creator role on tokens that have no vault yet. Rotate it with `set_config` through Squads.
- Privacy hides what happens after the ring deposit, not the loan itself. Private backing and claims wait on Helius access.
