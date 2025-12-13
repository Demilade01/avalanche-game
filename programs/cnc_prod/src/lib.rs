use anchor_lang::prelude::*;

pub mod instructions;
pub mod states;
pub mod errors;

pub use instructions::*;
pub use states::*;
pub use errors::*;

declare_id!("Dm7yMattBYiTpiNE7ubDf8UYMUb6hQ3tAj1nfpA7c3rf");

#[program]
pub mod cnc_prod {
    use super::*;

    pub fn initialize_vault(ctx: Context<InitializeVault>, amount: u64) -> Result<()> {
        ctx.accounts.init(amount, &ctx.bumps)
    }

    pub fn roulette_place_bet(
        ctx: Context<RoulettePlaceBet>,
        seed: u128,
        bet_type: u8,
        choice: u8,
        amount: u64,
    ) -> Result<()> {
        ctx.accounts.create_bet(&ctx.bumps, seed, bet_type, choice, amount)?;
        ctx.accounts.deposit(amount)
    }

    pub fn roulette_resolve_bet(ctx: Context<RouletteResolveBet>, sig: Vec<u8>) -> Result<()> {
        ctx.accounts.verify_ed25519_signature(&sig)?;
        ctx.accounts.resolve_bet(&sig, &ctx.bumps)
    }

    pub fn roulette_refund_bet(ctx: Context<RouletteRefundBet>) -> Result<()> {
        ctx.accounts.refund_bet(&ctx.bumps)
    }

    pub fn coinflip_place_bet(
        ctx: Context<CoinflipPlaceBet>,
        seed: u128,
        choice: u8,
        amount: u64,
    ) -> Result<()> {
        ctx.accounts.create_bet(&ctx.bumps, seed, choice, amount)?;
        ctx.accounts.deposit(amount)
    }

    pub fn coinflip_resolve_bet(ctx: Context<CoinflipResolveBet>, sig: Vec<u8>) -> Result<()> {
        ctx.accounts.verify_ed25519_signature(&sig)?;
        ctx.accounts.resolve_bet(&sig, &ctx.bumps)
    }

    pub fn coinflip_refund_bet(ctx: Context<CoinflipRefundBet>) -> Result<()> {
        ctx.accounts.refund_bet(&ctx.bumps)
    }

    pub fn slot_place_bet(ctx: Context<SlotPlaceBet>, seed: u128, amount: u64) -> Result<()> {
        ctx.accounts.create_bet(&ctx.bumps, seed, amount)?;
        ctx.accounts.deposit(amount)
    }

    pub fn slot_resolve_bet(ctx: Context<SlotResolveBet>, sig: Vec<u8>) -> Result<()> {
        ctx.accounts.verify_ed25519_signature(&sig)?;
        ctx.accounts.resolve_bet(&sig, &ctx.bumps)
    }

    pub fn slot_refund_bet(ctx: Context<SlotRefundBet>) -> Result<()> {
        ctx.accounts.refund_bet(&ctx.bumps)
    }

    pub fn aviator_place_bet(
        ctx: Context<AviatorPlaceBet>,
        seed: u128,
        target_multiplier_bps: u32,
        amount: u64,
    ) -> Result<()> {
        ctx.accounts
            .create_bet(&ctx.bumps, seed, target_multiplier_bps, amount)?;
        ctx.accounts.deposit(amount)
    }

    pub fn aviator_resolve_bet(ctx: Context<AviatorResolveBet>, sig: Vec<u8>) -> Result<()> {
        ctx.accounts.verify_ed25519_signature(&sig)?;
        ctx.accounts.resolve_bet(&sig, &ctx.bumps)
    }

    pub fn aviator_refund_bet(ctx: Context<AviatorRefundBet>) -> Result<()> {
        ctx.accounts.refund_bet(&ctx.bumps)
    }

    pub fn lp_deposit(ctx: Context<LpDeposit>, amount: u64) -> Result<()> {
        ctx.accounts.process_deposit(&ctx.bumps, amount)
    }

    pub fn lp_withdraw(ctx: Context<LpWithdraw>, amount: u64) -> Result<()> {
        ctx.accounts.process_withdraw(&ctx.bumps, amount)
    }
}
