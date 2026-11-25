//! BATS floor vaults: a SOL floor for any SPL / Token-2022 token, plus
//! no-liquidation loans against that floor.
//!
//! floor = backing / supply
//!   backing = vault lamports above rent + outstanding debt
//!   supply  = the mint's total supply (burns lower it; pool-held tokens count, which is conservative)
//!
//! Every instruction keeps the floor the same or raises it:
//!   deposit  -> backing up
//!   redeem   -> pays below floor (fee stays in vault)
//!   borrow   -> pays at most 90% of floor value, debt counted as backing
//!   repay    -> lamports in, debt out (no change)
//!   settle   -> collateral burned, debt written off; debt <= collateral x floor
//!
//! Exits (redeem, repay, settle) never check the pause flag.

#![cfg_attr(target_os = "solana", no_std)]

use pinocchio::{
    account_info::AccountInfo,
    instruction::{AccountMeta, Instruction, Signer},
    program_error::ProgramError,
    pubkey::{find_program_address, Pubkey},
    seeds,
    sysvars::{clock::Clock, rent::Rent, Sysvar},
    ProgramResult,
};
use pinocchio_pubkey::{declare_id, pubkey};
use pinocchio_system::instructions::{Allocate, Assign, CreateAccount, Transfer};

// Replace with your own: `solana-keygen new -o target/deploy/bats_floor-keypair.json`
declare_id!("DX4BjWYzK8mthqrsGSvvfiSGoZFweinEPQC23ykYQqe2");

#[cfg(target_os = "solana")]
pinocchio::program_entrypoint!(process_instruction);
#[cfg(target_os = "solana")]
pinocchio::no_allocator!();
#[cfg(target_os = "solana")]
pinocchio::nostd_panic_handler!();

// ---------- Programs ----------
const TOKEN_PROGRAM: Pubkey = pubkey!("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
const TOKEN_2022_PROGRAM: Pubkey = pubkey!("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb");
const BPF_LOADER_UPGRADEABLE: Pubkey = pubkey!("BPFLoaderUpgradeab1e11111111111111111111111");

// ---------- Parameters (basis points) ----------
const BPS: u128 = 10_000;
const REDEEM_FEE_BPS: u128 = 200; // 2% total
const REDEEM_TREASURY_BPS: u128 = 50; // 0.5% to BATS, 1.5% stays in vault
const ORIGINATION_BPS: u128 = 200; // 2% total
const ORIG_TREASURY_BPS: u128 = 50; // 0.5% to BATS
const ORIG_CREATOR_BPS: u128 = 50; // 0.5% to creator (stays in vault if none)
const MAX_LTV_BPS: u128 = 9_000; // borrow up to 90% of floor value
const MAX_DEBT_BPS: u128 = 5_000; // total debt <= 50% of backing
const MIN_FLOOR_BPS: u16 = 2_000; // launchpad split: floor share >= 20%
const MIN_TERM: i64 = 86_400; // 1 day
const MAX_TERM: i64 = 30 * 86_400; // 30 days

// ---------- Errors ----------
#[repr(u32)]
pub enum BatsError {
    InvalidInstruction = 1,
    BadAccount,
    BadMint,
    MintAuthorityLive,
    FreezeAuthorityLive,
    ExtensionNotAllowed,
    Paused,
    CapExceeded,
    ZeroAmount,
    InsufficientLiquidity,
    DebtCapExceeded,
    BadTerm,
    LoanExists,
    LoanNotExpired,
    LoanExpired,
    Unauthorized,
    CreatorAlreadySet,
    BadFloorShare,
    MathOverflow,
}
impl From<BatsError> for ProgramError {
    fn from(e: BatsError) -> Self {
        ProgramError::Custom(e as u32)
    }
}
macro_rules! req {
    ($cond:expr, $err:expr) => {
        if !($cond) {
            return Err($err.into());
        }
    };
}

// ---------- State layouts ----------
const CONFIG_DISC: u8 = 1;
const VAULT_DISC: u8 = 2;
const LOAN_DISC: u8 = 3;
const CONFIG_LEN: usize = 112;
const VAULT_LEN: usize = 120;
const LOAN_LEN: usize = 96;

#[derive(Clone, Copy)]
struct Config {
    bump: u8,
    admin: Pubkey,
    treasury: Pubkey,
    max_backing: u64, // 0 = no cap
    paused: bool,
    launch_authority: Pubkey, // must sign launchpad vaults (floor_bps > 0)
}
impl Config {
    fn load(ai: &AccountInfo) -> Result<Self, ProgramError> {
        req!(ai.is_owned_by(&ID), BatsError::BadAccount);
        let d = ai.try_borrow_data()?;
        req!(d.len() == CONFIG_LEN && d[0] == CONFIG_DISC, BatsError::BadAccount);
        let (pda, _) = find_program_address(&[b"config"], &ID);
        req!(ai.key() == &pda, BatsError::BadAccount);
        Ok(Self {
            bump: d[1],
            admin: d[2..34].try_into().unwrap(),
            treasury: d[34..66].try_into().unwrap(),
            max_backing: u64::from_le_bytes(d[66..74].try_into().unwrap()),
            paused: d[74] != 0,
            launch_authority: d[75..107].try_into().unwrap(),
        })
    }
    fn store(&self, ai: &AccountInfo) -> ProgramResult {
        let mut d = ai.try_borrow_mut_data()?;
        d[0] = CONFIG_DISC;
        d[1] = self.bump;
        d[2..34].copy_from_slice(&self.admin);
        d[34..66].copy_from_slice(&self.treasury);
        d[66..74].copy_from_slice(&self.max_backing.to_le_bytes());
        d[74] = self.paused as u8;
        d[75..107].copy_from_slice(&self.launch_authority);
        Ok(())
    }
}

#[derive(Clone, Copy)]
struct Vault {
    bump: u8,
    mint: Pubkey,
    token_program: Pubkey,
    creator: Pubkey, // all zeros = none
    floor_bps: u16,  // launchpad fee split recorded for the keeper; 0 for attached tokens
    debt: u64,
    created_at: i64,
}
impl Vault {
    fn load(ai: &AccountInfo) -> Result<Self, ProgramError> {
        req!(ai.is_owned_by(&ID), BatsError::BadAccount);
        let d = ai.try_borrow_data()?;
        req!(d.len() == VAULT_LEN && d[0] == VAULT_DISC, BatsError::BadAccount);
        Ok(Self {
            bump: d[1],
            mint: d[2..34].try_into().unwrap(),
            token_program: d[34..66].try_into().unwrap(),
            creator: d[66..98].try_into().unwrap(),
            floor_bps: u16::from_le_bytes(d[98..100].try_into().unwrap()),
            debt: u64::from_le_bytes(d[100..108].try_into().unwrap()),
            created_at: i64::from_le_bytes(d[108..116].try_into().unwrap()),
        })
    }
    fn store(&self, ai: &AccountInfo) -> ProgramResult {
        let mut d = ai.try_borrow_mut_data()?;
        d[0] = VAULT_DISC;
        d[1] = self.bump;
        d[2..34].copy_from_slice(&self.mint);
        d[34..66].copy_from_slice(&self.token_program);
        d[66..98].copy_from_slice(&self.creator);
        d[98..100].copy_from_slice(&self.floor_bps.to_le_bytes());
        d[100..108].copy_from_slice(&self.debt.to_le_bytes());
        d[108..116].copy_from_slice(&self.created_at.to_le_bytes());
        Ok(())
    }
    fn has_creator(&self) -> bool {
        self.creator != [0u8; 32]
    }
}

#[derive(Clone, Copy)]
struct Loan {
    bump: u8,
    vault: Pubkey,
    borrower: Pubkey,
    collateral: u64,
    principal: u64,
    expires_at: i64,
}
impl Loan {
    fn load(ai: &AccountInfo) -> Result<Self, ProgramError> {
        req!(ai.is_owned_by(&ID), BatsError::BadAccount);
        let d = ai.try_borrow_data()?;
        req!(d.len() == LOAN_LEN && d[0] == LOAN_DISC, BatsError::BadAccount);
        Ok(Self {
            bump: d[1],
            vault: d[2..34].try_into().unwrap(),
            borrower: d[34..66].try_into().unwrap(),
            collateral: u64::from_le_bytes(d[66..74].try_into().unwrap()),
            principal: u64::from_le_bytes(d[74..82].try_into().unwrap()),
            expires_at: i64::from_le_bytes(d[82..90].try_into().unwrap()),
        })
    }
    fn store(&self, ai: &AccountInfo) -> ProgramResult {
        let mut d = ai.try_borrow_mut_data()?;
        d[0] = LOAN_DISC;
        d[1] = self.bump;
        d[2..34].copy_from_slice(&self.vault);
        d[34..66].copy_from_slice(&self.borrower);
        d[66..74].copy_from_slice(&self.collateral.to_le_bytes());
        d[74..82].copy_from_slice(&self.principal.to_le_bytes());
        d[82..90].copy_from_slice(&self.expires_at.to_le_bytes());
        Ok(())
    }
}

// ---------- Helpers ----------
fn is_token_program(k: &Pubkey) -> bool {
    k == &TOKEN_PROGRAM || k == &TOKEN_2022_PROGRAM
}

/// Mint checks done once, at vault creation. Revoked authorities can never come back,
/// and Token-2022 extensions can't be added after the mint is initialized.
fn check_mint_at_init(mint: &AccountInfo, token_program: &AccountInfo) -> ProgramResult {
    req!(is_token_program(token_program.key()), BatsError::BadAccount);
    req!(mint.is_owned_by(token_program.key()), BatsError::BadMint);
    let d = mint.try_borrow_data()?;
    req!(d.len() >= 82 && d[45] == 1, BatsError::BadMint); // initialized
    // COption tags: 0 = None
    req!(u32::from_le_bytes(d[0..4].try_into().unwrap()) == 0, BatsError::MintAuthorityLive);
    req!(u32::from_le_bytes(d[46..50].try_into().unwrap()) == 0, BatsError::FreezeAuthorityLive);
    if d.len() > 82 {
        // Token-2022 with extensions: [0..82] base, padding to 165, [165] account type, TLV from 166
        req!(token_program.key() == &TOKEN_2022_PROGRAM, BatsError::BadMint);
        req!(d.len() > 166 && d[165] == 1, BatsError::BadMint);
        let mut i = 166usize;
        while i + 4 <= d.len() {
            let t = u16::from_le_bytes([d[i], d[i + 1]]);
            let l = u16::from_le_bytes([d[i + 2], d[i + 3]]) as usize;
            if t == 0 {
                break;
            }
            // allow only MetadataPointer (18) and TokenMetadata (19)
            req!(t == 18 || t == 19, BatsError::ExtensionNotAllowed);
            i += 4 + l;
        }
    }
    Ok(())
}

fn mint_supply_decimals(mint: &AccountInfo) -> Result<(u64, u8), ProgramError> {
    let d = mint.try_borrow_data()?;
    req!(d.len() >= 82, BatsError::BadMint);
    Ok((u64::from_le_bytes(d[36..44].try_into().unwrap()), d[44]))
}

fn check_token_account(
    ai: &AccountInfo,
    token_program: &Pubkey,
    mint: &Pubkey,
    owner: &Pubkey,
) -> ProgramResult {
    req!(ai.is_owned_by(token_program), BatsError::BadAccount);
    let d = ai.try_borrow_data()?;
    req!(d.len() >= 165, BatsError::BadAccount);
    req!(&d[0..32] == mint.as_ref(), BatsError::BadAccount);
    req!(&d[32..64] == owner.as_ref(), BatsError::BadAccount);
    Ok(())
}

fn rent_floor(len: usize) -> Result<u64, ProgramError> {
    Ok(Rent::get()?.minimum_balance(len))
}

/// (backing, liquid) in lamports.
fn backing(vault_ai: &AccountInfo, debt: u64) -> Result<(u128, u64), ProgramError> {
    let liquid = vault_ai
        .lamports()
        .checked_sub(rent_floor(VAULT_LEN)?)
        .ok_or(BatsError::MathOverflow)?;
    Ok((liquid as u128 + debt as u128, liquid))
}

/// Create a PDA owned by this program. Works even if someone pre-funded the address
/// (a plain CreateAccount would fail and block the vault or loan forever).
fn create_pda(payer: &AccountInfo, pda: &AccountInfo, space: usize, signer: Signer) -> ProgramResult {
    let need = rent_floor(space)?;
    let have = pda.lamports();
    if have == 0 {
        return CreateAccount { from: payer, to: pda, lamports: need, space: space as u64, owner: &ID }
            .invoke_signed(&[signer]);
    }
    req!(pda.data_is_empty() && pda.is_owned_by(&pinocchio_system::ID), BatsError::BadAccount);
    if have < need {
        Transfer { from: payer, to: pda, lamports: need - have }.invoke()?;
    }
    Allocate { account: pda, space: space as u64 }.invoke_signed(&[signer.clone()])?;
    Assign { account: pda, owner: &ID }.invoke_signed(&[signer])
}

fn mul_div(a: u128, b: u128, c: u128) -> Result<u128, ProgramError> {
    req!(c != 0, BatsError::MathOverflow);
    Ok(a.checked_mul(b).ok_or(BatsError::MathOverflow)? / c)
}

fn to_u64(x: u128) -> Result<u64, ProgramError> {
    u64::try_from(x).map_err(|_| BatsError::MathOverflow.into())
}

/// Pure quote math, shared by the program and the tests.
pub mod math {
    pub const BPS: u128 = 10_000;
    /// (payout_to_holder, to_treasury) for redeeming `amount` of `supply` against `backing`.
    pub fn redeem_quote(amount: u128, backing: u128, supply: u128) -> Option<(u128, u128)> {
        if supply == 0 { return None; }
        let gross = amount.checked_mul(backing)? / supply;
        let fee = gross.checked_mul(super::REDEEM_FEE_BPS)? / BPS;
        let t = gross.checked_mul(super::REDEEM_TREASURY_BPS)? / BPS;
        Some((gross - fee, t))
    }
    /// (principal, to_borrower, to_treasury, to_creator)
    pub fn borrow_quote(collateral: u128, backing: u128, supply: u128, has_creator: bool) -> Option<(u128, u128, u128, u128)> {
        if supply == 0 { return None; }
        let principal = (collateral.checked_mul(backing)? / supply).checked_mul(super::MAX_LTV_BPS)? / BPS;
        let orig = principal.checked_mul(super::ORIGINATION_BPS)? / BPS;
        let t = principal.checked_mul(super::ORIG_TREASURY_BPS)? / BPS;
        let c = if has_creator { principal.checked_mul(super::ORIG_CREATOR_BPS)? / BPS } else { 0 };
        Some((principal, principal - orig, t, c))
    }
}

fn move_lamports(from: &AccountInfo, to: &AccountInfo, amount: u64) -> ProgramResult {
    if amount == 0 {
        return Ok(());
    }
    {
        let mut f = from.try_borrow_mut_lamports()?;
        *f = f.checked_sub(amount).ok_or(BatsError::MathOverflow)?;
    }
    let mut t = to.try_borrow_mut_lamports()?;
    *t = t.checked_add(amount).ok_or(BatsError::MathOverflow)?;
    Ok(())
}

fn token_transfer_checked(
    token_program: &AccountInfo,
    from: &AccountInfo,
    mint: &AccountInfo,
    to: &AccountInfo,
    authority: &AccountInfo,
    amount: u64,
    decimals: u8,
    signers: &[Signer],
) -> ProgramResult {
    let mut data = [0u8; 10];
    data[0] = 12; // TransferChecked
    data[1..9].copy_from_slice(&amount.to_le_bytes());
    data[9] = decimals;
    let metas = [
        AccountMeta::writable(from.key()),
        AccountMeta::readonly(mint.key()),
        AccountMeta::writable(to.key()),
        AccountMeta::readonly_signer(authority.key()),
    ];
    let ix = Instruction { program_id: token_program.key(), accounts: &metas, data: &data };
    pinocchio::cpi::invoke_signed(&ix, &[from, mint, to, authority], signers)
}

fn token_burn_checked(
    token_program: &AccountInfo,
    account: &AccountInfo,
    mint: &AccountInfo,
    authority: &AccountInfo,
    amount: u64,
    decimals: u8,
    signers: &[Signer],
) -> ProgramResult {
    let mut data = [0u8; 10];
    data[0] = 15; // BurnChecked
    data[1..9].copy_from_slice(&amount.to_le_bytes());
    data[9] = decimals;
    let metas = [
        AccountMeta::writable(account.key()),
        AccountMeta::writable(mint.key()),
        AccountMeta::readonly_signer(authority.key()),
    ];
    let ix = Instruction { program_id: token_program.key(), accounts: &metas, data: &data };
    pinocchio::cpi::invoke_signed(&ix, &[account, mint, authority], signers)
}

fn read_u64(data: &[u8], at: usize) -> Result<u64, ProgramError> {
    data.get(at..at + 8)
        .map(|b| u64::from_le_bytes(b.try_into().unwrap()))
        .ok_or(BatsError::InvalidInstruction.into())
}
fn read_i64(data: &[u8], at: usize) -> Result<i64, ProgramError> {
    Ok(read_u64(data, at)? as i64)
}
fn read_key(data: &[u8], at: usize) -> Result<Pubkey, ProgramError> {
    data.get(at..at + 32)
        .map(|b| b.try_into().unwrap())
        .ok_or(BatsError::InvalidInstruction.into())
}

/// Common checks tying a vault to its mint + token program.
fn check_vault_accounts(
    vault_ai: &AccountInfo,
    v: &Vault,
    mint: &AccountInfo,
    token_program: &AccountInfo,
) -> ProgramResult {
    req!(mint.key() == &v.mint, BatsError::BadAccount);
    req!(token_program.key() == &v.token_program, BatsError::BadAccount);
    let (pda, _) = find_program_address(&[b"vault", mint.key()], &ID);
    req!(vault_ai.key() == &pda, BatsError::BadAccount);
    Ok(())
}

// ---------- Entrypoint ----------
pub fn process_instruction(
    _program_id: &Pubkey,
    accounts: &[AccountInfo],
    data: &[u8],
) -> ProgramResult {
    let (tag, rest) = data.split_first().ok_or(BatsError::InvalidInstruction)?;
    match tag {
        0 => init_config(accounts, rest),
        1 => init_vault(accounts, rest),
        2 => deposit(accounts, rest),
        3 => redeem(accounts, rest),
        4 => borrow(accounts, rest),
        5 => repay(accounts),
        6 => extend(accounts, rest),
        7 => settle(accounts),
        8 => set_creator(accounts, rest),
        9 => set_config(accounts, rest),
        10 => set_admin(accounts, rest),
        _ => Err(BatsError::InvalidInstruction.into()),
    }
}

/// 0. [admin (s,w), config (w), system, program_data]  data: treasury[32], max_backing u64, launch_authority[32]
/// Only the program's upgrade authority may initialize, so nobody can front-run it after deploy.
fn init_config(accounts: &[AccountInfo], data: &[u8]) -> ProgramResult {
    let [admin, config, _system, program_data, ..] = accounts else {
        return Err(ProgramError::NotEnoughAccountKeys);
    };
    req!(admin.is_signer(), ProgramError::MissingRequiredSignature);
    let (pd, _) = find_program_address(&[&ID], &BPF_LOADER_UPGRADEABLE);
    req!(program_data.key() == &pd && program_data.is_owned_by(&BPF_LOADER_UPGRADEABLE), BatsError::BadAccount);
    {
        // ProgramData: u32 tag (3), u64 slot, Option<Pubkey> upgrade authority
        let d = program_data.try_borrow_data()?;
        req!(d.len() >= 45 && d[0..4] == [3, 0, 0, 0] && d[12] == 1, BatsError::Unauthorized);
        req!(&d[13..45] == admin.key().as_ref(), BatsError::Unauthorized);
    }
    req!(config.data_is_empty(), BatsError::BadAccount);
    let (pda, bump) = find_program_address(&[b"config"], &ID);
    req!(config.key() == &pda, BatsError::BadAccount);
    let bump_ref = [bump];
    let s = seeds!(b"config", &bump_ref);
    create_pda(admin, config, CONFIG_LEN, Signer::from(&s))?;
    Config {
        bump,
        admin: *admin.key(),
        treasury: read_key(data, 0)?,
        max_backing: read_u64(data, 32)?,
        paused: false,
        launch_authority: read_key(data, 40)?,
    }
    .store(config)
}

/// 1. [payer (s,w), config, vault (w), mint, token_program, system, launch_authority (s, launchpad only)]
///    data: floor_bps u16, then creator[32] when floor_bps > 0
/// Attaching (floor_bps = 0) is permissionless and records no creator. A launchpad vault (floor_bps >= 2000)
/// needs the config's launch authority to sign, and records the creator at creation.
fn init_vault(accounts: &[AccountInfo], data: &[u8]) -> ProgramResult {
    let [payer, config, vault, mint, token_program, _system, rest @ ..] = accounts else {
        return Err(ProgramError::NotEnoughAccountKeys);
    };
    req!(payer.is_signer(), ProgramError::MissingRequiredSignature);
    let cfg = Config::load(config)?;
    req!(!cfg.paused, BatsError::Paused);
    let floor_bps = u16::from_le_bytes(
        data.get(0..2).ok_or(BatsError::InvalidInstruction)?.try_into().unwrap(),
    );
    req!(floor_bps == 0 || (MIN_FLOOR_BPS..=10_000).contains(&floor_bps), BatsError::BadFloorShare);
    let creator = if floor_bps == 0 {
        [0u8; 32]
    } else {
        let la = rest.first().ok_or(ProgramError::NotEnoughAccountKeys)?;
        req!(la.is_signer() && la.key() == &cfg.launch_authority, BatsError::Unauthorized);
        read_key(data, 2)?
    };
    check_mint_at_init(mint, token_program)?;

    let (pda, bump) = find_program_address(&[b"vault", mint.key()], &ID);
    req!(vault.key() == &pda, BatsError::BadAccount);
    req!(vault.data_is_empty(), BatsError::BadAccount);
    let bump_ref = [bump];
    let s = seeds!(b"vault", mint.key(), &bump_ref);
    // SOL sent to the vault address before it exists becomes backing.
    create_pda(payer, vault, VAULT_LEN, Signer::from(&s))?;
    Vault {
        bump,
        mint: *mint.key(),
        token_program: *token_program.key(),
        creator,
        floor_bps,
        debt: 0,
        created_at: Clock::get()?.unix_timestamp,
    }
    .store(vault)
}

/// 2. [depositor (s,w), config, vault (w), system]  data: lamports u64
fn deposit(accounts: &[AccountInfo], data: &[u8]) -> ProgramResult {
    let [depositor, config, vault, _system, ..] = accounts else {
        return Err(ProgramError::NotEnoughAccountKeys);
    };
    req!(depositor.is_signer(), ProgramError::MissingRequiredSignature);
    let cfg = Config::load(config)?;
    req!(!cfg.paused, BatsError::Paused);
    let v = Vault::load(vault)?;
    let amount = read_u64(data, 0)?;
    req!(amount > 0, BatsError::ZeroAmount);
    if cfg.max_backing > 0 {
        let (b, _) = backing(vault, v.debt)?;
        req!(b + amount as u128 <= cfg.max_backing as u128, BatsError::CapExceeded);
    }
    Transfer { from: depositor, to: vault, lamports: amount }.invoke()
}

/// 3. [holder (s,w), holder_token (w), mint (w), vault (w), config, treasury (w), token_program]
///    data: amount u64 (token base units)
fn redeem(accounts: &[AccountInfo], data: &[u8]) -> ProgramResult {
    let [holder, holder_token, mint, vault, config, treasury, token_program, ..] = accounts else {
        return Err(ProgramError::NotEnoughAccountKeys);
    };
    req!(holder.is_signer(), ProgramError::MissingRequiredSignature);
    let cfg = Config::load(config)?;
    req!(treasury.key() == &cfg.treasury, BatsError::BadAccount);
    let v = Vault::load(vault)?;
    check_vault_accounts(vault, &v, mint, token_program)?;
    check_token_account(holder_token, token_program.key(), mint.key(), holder.key())?;

    let amount = read_u64(data, 0)?;
    req!(amount > 0, BatsError::ZeroAmount);
    let (supply, decimals) = mint_supply_decimals(mint)?;
    let (b, liquid) = backing(vault, v.debt)?;
    let (payout, to_treasury) =
        math::redeem_quote(amount as u128, b, supply as u128).ok_or(BatsError::MathOverflow)?;
    let (payout, to_treasury) = (to_u64(payout)?, to_u64(to_treasury)?);
    req!(payout > 0, BatsError::ZeroAmount);
    req!(payout as u128 + to_treasury as u128 <= liquid as u128, BatsError::InsufficientLiquidity);

    // CPI first, lamport moves last.
    token_burn_checked(token_program, holder_token, mint, holder, amount, decimals, &[])?;
    move_lamports(vault, holder, payout)?;
    move_lamports(vault, treasury, to_treasury)
}

/// 4. [borrower (s,w), borrower_token (w), escrow (w), mint, vault (w), loan (w), config,
///     treasury (w), creator (w), token_program, system]
///    data: collateral u64, term_secs i64
///    `creator` must be the vault's creator when one is set; otherwise pass the treasury again.
fn borrow(accounts: &[AccountInfo], data: &[u8]) -> ProgramResult {
    let [borrower, borrower_token, escrow, mint, vault, loan, config, treasury, creator, token_program, _system, ..] =
        accounts
    else {
        return Err(ProgramError::NotEnoughAccountKeys);
    };
    req!(borrower.is_signer(), ProgramError::MissingRequiredSignature);
    let cfg = Config::load(config)?;
    req!(!cfg.paused, BatsError::Paused);
    req!(treasury.key() == &cfg.treasury, BatsError::BadAccount);
    let mut v = Vault::load(vault)?;
    check_vault_accounts(vault, &v, mint, token_program)?;
    if v.has_creator() {
        req!(creator.key() == &v.creator, BatsError::BadAccount);
    }
    check_token_account(borrower_token, token_program.key(), mint.key(), borrower.key())?;
    check_token_account(escrow, token_program.key(), mint.key(), vault.key())?;

    let collateral = read_u64(data, 0)?;
    let term = read_i64(data, 8)?;
    req!(collateral > 0, BatsError::ZeroAmount);
    req!((MIN_TERM..=MAX_TERM).contains(&term), BatsError::BadTerm);

    let (pda, loan_bump) = find_program_address(&[b"loan", vault.key(), borrower.key()], &ID);
    req!(loan.key() == &pda, BatsError::BadAccount);
    req!(loan.data_is_empty() && !loan.is_owned_by(&ID), BatsError::LoanExists);

    let (supply, decimals) = mint_supply_decimals(mint)?;
    let (b, liquid) = backing(vault, v.debt)?;
    let (principal, to_borrower, to_treasury, to_creator) =
        math::borrow_quote(collateral as u128, b, supply as u128, v.has_creator())
            .ok_or(BatsError::MathOverflow)?;
    req!(principal > 0, BatsError::ZeroAmount);
    req!(
        v.debt as u128 + principal <= mul_div(b, MAX_DEBT_BPS, BPS)?,
        BatsError::DebtCapExceeded
    );
    let out = to_borrower + to_treasury + to_creator;
    let (to_borrower, to_treasury, to_creator) =
        (to_u64(to_borrower)?, to_u64(to_treasury)?, to_u64(to_creator)?);
    req!(out <= liquid as u128, BatsError::InsufficientLiquidity);

    // CPIs
    token_transfer_checked(token_program, borrower_token, mint, escrow, borrower, collateral, decimals, &[])?;
    let bump_ref = [loan_bump];
    let s = seeds!(b"loan", vault.key(), borrower.key(), &bump_ref);
    create_pda(borrower, loan, LOAN_LEN, Signer::from(&s))?;

    // State
    let now = Clock::get()?.unix_timestamp;
    let principal = to_u64(principal)?;
    Loan {
        bump: loan_bump,
        vault: *vault.key(),
        borrower: *borrower.key(),
        collateral,
        principal,
        expires_at: now + term,
    }
    .store(loan)?;
    v.debt = v.debt.checked_add(principal).ok_or(BatsError::MathOverflow)?;
    v.store(vault)?;

    // Lamports last
    move_lamports(vault, borrower, to_borrower)?;
    move_lamports(vault, treasury, to_treasury)?;
    move_lamports(vault, creator, to_creator)
}

/// 5. [borrower (s,w), borrower_token (w), escrow (w), mint, vault (w), loan (w), token_program, system]
/// Allowed any time until the loan is settled, even after expiry.
fn repay(accounts: &[AccountInfo]) -> ProgramResult {
    let [borrower, borrower_token, escrow, mint, vault, loan, token_program, _system, ..] = accounts
    else {
        return Err(ProgramError::NotEnoughAccountKeys);
    };
    req!(borrower.is_signer(), ProgramError::MissingRequiredSignature);
    let mut v = Vault::load(vault)?;
    check_vault_accounts(vault, &v, mint, token_program)?;
    let l = Loan::load(loan)?;
    req!(&l.vault == vault.key() && &l.borrower == borrower.key(), BatsError::BadAccount);
    check_token_account(borrower_token, token_program.key(), mint.key(), borrower.key())?;
    check_token_account(escrow, token_program.key(), mint.key(), vault.key())?;
    let (_, decimals) = mint_supply_decimals(mint)?;

    Transfer { from: borrower, to: vault, lamports: l.principal }.invoke()?;
    let bump_ref = [v.bump];
    let s = seeds!(b"vault", mint.key(), &bump_ref);
    token_transfer_checked(
        token_program, escrow, mint, borrower_token, vault, l.collateral, decimals,
        &[Signer::from(&s)],
    )?;

    v.debt = v.debt.checked_sub(l.principal).ok_or(BatsError::MathOverflow)?;
    v.store(vault)?;
    let rent = loan.lamports();
    move_lamports(loan, borrower, rent)?;
    loan.close()
}

/// 6. [borrower (s,w), vault (w), loan (w), config, treasury (w), creator (w), system]
///    data: term_secs i64. Pays the 2% origination fee again; only before expiry.
fn extend(accounts: &[AccountInfo], data: &[u8]) -> ProgramResult {
    let [borrower, vault, loan, config, treasury, creator, _system, ..] = accounts else {
        return Err(ProgramError::NotEnoughAccountKeys);
    };
    req!(borrower.is_signer(), ProgramError::MissingRequiredSignature);
    let cfg = Config::load(config)?;
    req!(treasury.key() == &cfg.treasury, BatsError::BadAccount);
    let v = Vault::load(vault)?;
    if v.has_creator() {
        req!(creator.key() == &v.creator, BatsError::BadAccount);
    }
    let mut l = Loan::load(loan)?;
    req!(&l.vault == vault.key() && &l.borrower == borrower.key(), BatsError::BadAccount);
    let now = Clock::get()?.unix_timestamp;
    req!(now <= l.expires_at, BatsError::LoanExpired);
    let term = read_i64(data, 0)?;
    req!((MIN_TERM..=MAX_TERM).contains(&term), BatsError::BadTerm);

    let p = l.principal as u128;
    let fee = to_u64(mul_div(p, ORIGINATION_BPS, BPS)?)?;
    let to_treasury = to_u64(mul_div(p, ORIG_TREASURY_BPS, BPS)?)?;
    let to_creator = if v.has_creator() { to_u64(mul_div(p, ORIG_CREATOR_BPS, BPS)?)? } else { 0 };
    let to_vault = fee - to_treasury - to_creator;

    Transfer { from: borrower, to: vault, lamports: to_vault }.invoke()?;
    Transfer { from: borrower, to: treasury, lamports: to_treasury }.invoke()?;
    if to_creator > 0 {
        Transfer { from: borrower, to: creator, lamports: to_creator }.invoke()?;
    }
    l.expires_at = now + term;
    l.store(loan)
}

/// 7. [caller (s), vault (w), loan (w), escrow (w), mint (w), borrower (w), token_program]
/// Anyone may settle an expired loan: collateral is burned, debt written off.
fn settle(accounts: &[AccountInfo]) -> ProgramResult {
    let [caller, vault, loan, escrow, mint, borrower, token_program, ..] = accounts else {
        return Err(ProgramError::NotEnoughAccountKeys);
    };
    req!(caller.is_signer(), ProgramError::MissingRequiredSignature);
    let mut v = Vault::load(vault)?;
    check_vault_accounts(vault, &v, mint, token_program)?;
    let l = Loan::load(loan)?;
    req!(&l.vault == vault.key() && &l.borrower == borrower.key(), BatsError::BadAccount);
    req!(Clock::get()?.unix_timestamp > l.expires_at, BatsError::LoanNotExpired);
    check_token_account(escrow, token_program.key(), mint.key(), vault.key())?;
    let (_, decimals) = mint_supply_decimals(mint)?;

    let bump_ref = [v.bump];
    let s = seeds!(b"vault", mint.key(), &bump_ref);
    token_burn_checked(token_program, escrow, mint, vault, l.collateral, decimals, &[Signer::from(&s)])?;

    v.debt = v.debt.checked_sub(l.principal).ok_or(BatsError::MathOverflow)?;
    v.store(vault)?;
    let rent = loan.lamports();
    move_lamports(loan, borrower, rent)?;
    loan.close()
}

/// 8. [admin (s), config, vault (w)]  data: creator[32]. Once per vault.
fn set_creator(accounts: &[AccountInfo], data: &[u8]) -> ProgramResult {
    let [admin, config, vault, ..] = accounts else {
        return Err(ProgramError::NotEnoughAccountKeys);
    };
    req!(admin.is_signer(), ProgramError::MissingRequiredSignature);
    let cfg = Config::load(config)?;
    req!(admin.key() == &cfg.admin, BatsError::Unauthorized);
    let mut v = Vault::load(vault)?;
    req!(!v.has_creator(), BatsError::CreatorAlreadySet);
    v.creator = read_key(data, 0)?;
    v.store(vault)
}

/// 9. [admin (s), config (w)]  data: treasury[32], max_backing u64, paused u8, launch_authority[32]
fn set_config(accounts: &[AccountInfo], data: &[u8]) -> ProgramResult {
    let [admin, config, ..] = accounts else {
        return Err(ProgramError::NotEnoughAccountKeys);
    };
    req!(admin.is_signer(), ProgramError::MissingRequiredSignature);
    let mut cfg = Config::load(config)?;
    req!(admin.key() == &cfg.admin, BatsError::Unauthorized);
    cfg.treasury = read_key(data, 0)?;
    cfg.max_backing = read_u64(data, 32)?;
    cfg.paused = *data.get(40).ok_or(BatsError::InvalidInstruction)? != 0;
    cfg.launch_authority = read_key(data, 41)?;
    cfg.store(config)
}

/// 10. [admin (s), config (w)]  data: new_admin[32]. Hand the config to a Squads multisig.
fn set_admin(accounts: &[AccountInfo], data: &[u8]) -> ProgramResult {
    let [admin, config, ..] = accounts else {
        return Err(ProgramError::NotEnoughAccountKeys);
    };
    req!(admin.is_signer(), ProgramError::MissingRequiredSignature);
    let mut cfg = Config::load(config)?;
    req!(admin.key() == &cfg.admin, BatsError::Unauthorized);
    let new_admin = read_key(data, 0)?;
    req!(new_admin != [0u8; 32], BatsError::BadAccount);
    cfg.admin = new_admin;
    cfg.store(config)
}
