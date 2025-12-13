use anchor_instruction_sysvar::Ed25519InstructionSignatures;
use anchor_lang::{
    prelude::*,
    system_program::{transfer, Transfer},
};
use solana_program::{ed25519_program, hash::hash, sysvar};
use solana_program::sysvar::instructions::{load_current_index_checked, load_instruction_at_checked};

use crate::{errors::CasinoError, states::AviatorBet};

const HOUSE_EDGE_BPS: u16 = 150;
const BPS: u64 = 10_000;
const MIN_BET_LAMPORTS: u64 = 10_000_000; // 0.01 SOL
const MAX_BET_LAMPORTS: u64 = 10_000_000_000; // 10 SOL
const MIN_TARGET_BPS: u32 = 10_100; // 1.01x
const MAX_TARGET_BPS: u32 = 500_000; // 50x cap to avoid overflow
const TIMEOUT_SLOTS: u64 = 1_000;

#[derive(Accounts)]
#[instruction(seed: u128)]
pub struct AviatorPlaceBet<'info> {
    #[account(mut)]
    pub player: Signer<'info>,
    /// CHECK: will be checked in the main function
    pub house: UncheckedAccount<'info>,
    #[account(
        mut,
        seeds = [b"casino_vault", house.key().as_ref()],
        bump
    )]
    pub vault: SystemAccount<'info>,
    #[account(
        init,
        payer = player,
        space = AviatorBet::DISCRIMINATOR.len() + AviatorBet::INIT_SPACE,
        seeds = [b"aviator_bet", player.key().as_ref(), seed.to_le_bytes().as_ref()],
        bump
    )]
    pub bet: Account<'info, AviatorBet>,
    pub system_program: Program<'info, System>,
}

impl<'info> AviatorPlaceBet<'info> {
    pub fn create_bet(
        &mut self,
        bumps: &AviatorPlaceBetBumps,
        seed: u128,
        target_multiplier_bps: u32,
        amount: u64,
    ) -> Result<()> {
        require!(amount >= MIN_BET_LAMPORTS, CasinoError::MinimumBet);
        require!(amount <= MAX_BET_LAMPORTS, CasinoError::MaximumBet);
        require!(
            target_multiplier_bps >= MIN_TARGET_BPS && target_multiplier_bps <= MAX_TARGET_BPS,
            CasinoError::InvalidBetChoice
        );

        self.bet.set_inner(AviatorBet {
            slot: Clock::get()?.slot,
            player: self.player.key(),
            seed,
            amount,
            target_multiplier_bps,
            bump: bumps.bet,
        });
        Ok(())
    }

    pub fn deposit(&mut self, amount: u64) -> Result<()> {
        let accounts = Transfer {
            from: self.player.to_account_info(),
            to: self.vault.to_account_info(),
        };

        let ctx = CpiContext::new(self.system_program.to_account_info(), accounts);
        transfer(ctx, amount)
    }
}

#[derive(Accounts)]
pub struct AviatorResolveBet<'info> {
    #[account(mut, address = bet.player)]
    /// CHECK: Player validated via bet
    pub player: UncheckedAccount<'info>,
    /// CHECK: will be checked in the main function
    pub house: UncheckedAccount<'info>,
    #[account(mut)]
    pub resolver: Signer<'info>,
    #[account(
        mut,
        seeds = [b"casino_vault", house.key().as_ref()],
        bump
    )]
    pub vault: SystemAccount<'info>,
    #[account(
        mut,
        close = player,
        seeds = [b"aviator_bet", player.key().as_ref(), bet.seed.to_le_bytes().as_ref()],
        bump = bet.bump
    )]
    pub bet: Account<'info, AviatorBet>,
    #[account(
        address = sysvar::instructions::ID @ CasinoError::InstructionSysvarNotFound,
    )]
    /// CHECK: instruction sysvar
    pub instruction_sysvar: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
}

impl<'info> AviatorResolveBet<'info> {
    pub fn resolve_bet(&mut self, sig: &[u8], bumps: &AviatorResolveBetBumps) -> Result<()> {
        let crash_bps = Self::derive_crash(sig);
        let payout = self.calculate_payout(crash_bps)?;

        if payout > 0 {
            let signer_seeds: [&[&[u8]]; 1] =
                [&[b"casino_vault", &self.house.key().to_bytes(), &[bumps.vault]]];

            let transfer_ctx = CpiContext::new_with_signer(
                self.system_program.to_account_info(),
                Transfer {
                    from: self.vault.to_account_info(),
                    to: self.player.to_account_info(),
                },
                &signer_seeds,
            );

            transfer(transfer_ctx, payout)?;
        }

        Ok(())
    }

    pub fn verify_ed25519_signature(&self, sig: &[u8]) -> Result<()> {
        let cur_index =
            load_current_index_checked(&self.instruction_sysvar.to_account_info())? as usize;
        let ix = load_instruction_at_checked(
            cur_index.saturating_sub(1),
            &self.instruction_sysvar.to_account_info(),
        )?;

        require_keys_eq!(ix.program_id, ed25519_program::ID, CasinoError::Ed25519Program);
        require_eq!(ix.accounts.len(), 0, CasinoError::Ed25519Accounts);

        let signatures =
            Ed25519InstructionSignatures::unpack(ix.data.as_slice()).unwrap().0;

        require_eq!(signatures.len(), 1, CasinoError::Ed25519DataLength);
        let signature = signatures.get(0).ok_or(CasinoError::Ed25519Signature)?;

        require!(signature.is_verifiable, CasinoError::Ed25519Signature);
        require_keys_eq!(
            signature.public_key.unwrap(),
            self.house.key(),
            CasinoError::Ed25519Pubkey
        );
        require!(
            signature.signature.unwrap().eq(sig),
            CasinoError::Ed25519Signature
        );
        require!(
            signature.message.as_ref().unwrap().eq(self.bet.to_slice().as_slice()),
            CasinoError::Ed25519Message
        );

        Ok(())
    }

    fn derive_crash(sig: &[u8]) -> u32 {
        let h = hash(sig).to_bytes();
        let mut half = [0u8; 16];
        half.copy_from_slice(&h[0..16]);
        let lower = u128::from_le_bytes(half);
        half.copy_from_slice(&h[16..32]);
        let upper = u128::from_le_bytes(half);
        let roll = lower.wrapping_add(upper).wrapping_rem(10_000) as u32; // 0..9999
        // Map to 1.00x - 30.00x roughly: 10000 + roll*290 (max 3_9990) ~ 39x, clamp at max target cap
        let crash = 10_000u32
            .saturating_add(roll.saturating_mul(290));
        crash.min(MAX_TARGET_BPS)
    }

    fn calculate_payout(&self, crash_bps: u32) -> Result<u64> {
        if crash_bps < self.bet.target_multiplier_bps {
            return Ok(0);
        }
        let amount = self.bet.amount as u128;
        let payout = amount
            .checked_mul(self.bet.target_multiplier_bps as u128)
            .ok_or(CasinoError::Overflow)?
            .checked_mul((BPS - HOUSE_EDGE_BPS as u64) as u128)
            .ok_or(CasinoError::Overflow)?
            .checked_div(BPS as u128)
            .ok_or(CasinoError::Overflow)? as u64;
        Ok(payout)
    }
}

#[derive(Accounts)]
pub struct AviatorRefundBet<'info> {
    #[account(mut)]
    pub player: Signer<'info>,
    /// CHECK: will be checked in the main function
    pub house: UncheckedAccount<'info>,
    #[account(
        mut,
        seeds = [b"casino_vault", house.key().as_ref()],
        bump
    )]
    pub vault: SystemAccount<'info>,
    #[account(
        mut,
        close = player,
        seeds = [b"aviator_bet", player.key().as_ref(), bet.seed.to_le_bytes().as_ref()],
        bump = bet.bump
    )]
    pub bet: Account<'info, AviatorBet>,
    pub system_program: Program<'info, System>,
}

impl<'info> AviatorRefundBet<'info> {
    pub fn refund_bet(&mut self, bumps: &AviatorRefundBetBumps) -> Result<()> {
        let slot = Clock::get()?.slot;
        require!(
            slot.saturating_sub(self.bet.slot) > TIMEOUT_SLOTS,
            CasinoError::TimeoutNotReached
        );

        let accounts = Transfer {
            from: self.vault.to_account_info(),
            to: self.player.to_account_info(),
        };

        let signer_seeds: &[&[&[u8]]] =
            &[&[b"casino_vault", &self.house.key().to_bytes(), &[bumps.vault]]];

        let ctx = CpiContext::new_with_signer(
            self.system_program.to_account_info(),
            accounts,
            signer_seeds,
        );

        transfer(ctx, self.bet.amount)
    }
}

