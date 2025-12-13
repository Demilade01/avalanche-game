use anchor_instruction_sysvar::Ed25519InstructionSignatures;
use anchor_lang::{
    prelude::*,
    system_program::{transfer, Transfer},
};
use solana_program::{ed25519_program, hash::hash, sysvar};
use solana_program::sysvar::instructions::{load_current_index_checked, load_instruction_at_checked};

use crate::{errors::CasinoError, states::RouletteBet};

const HOUSE_EDGE_BPS: u16 = 150;
const BPS: u64 = 10_000;
const MIN_BET_LAMPORTS: u64 = 10_000_000; // 0.01 SOL
const MAX_BET_LAMPORTS: u64 = 10_000_000_000; // 10 SOL
const TIMEOUT_SLOTS: u64 = 1_000;

#[derive(Accounts)]
#[instruction(seed: u128)]
pub struct RoulettePlaceBet<'info> {
    #[account(mut)]
    pub player: Signer<'info>,
    /// CHECK: house authority; validated via PDA seeds and signatures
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
        space = RouletteBet::DISCRIMINATOR.len() + RouletteBet::INIT_SPACE,
        seeds = [b"roulette_bet", player.key().as_ref(), seed.to_le_bytes().as_ref()],
        bump
    )]
    pub bet: Account<'info, RouletteBet>,
    pub system_program: Program<'info, System>,
}

impl<'info> RoulettePlaceBet<'info> {
    pub fn create_bet(
        &mut self,
        bumps: &RoulettePlaceBetBumps,
        seed: u128,
        bet_type: u8,
        choice: u8,
        amount: u64,
    ) -> Result<()> {
        require!(amount >= MIN_BET_LAMPORTS, CasinoError::MinimumBet);
        require!(amount <= MAX_BET_LAMPORTS, CasinoError::MaximumBet);
        Self::validate_bet(bet_type, choice)?;

        self.bet.set_inner(RouletteBet {
            slot: Clock::get()?.slot,
            player: self.player.key(),
            seed,
            amount,
            bet_type,
            choice,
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

    fn validate_bet(bet_type: u8, choice: u8) -> Result<()> {
        match bet_type {
            // straight bet on 0-36
            0 => {
                require!(choice <= 36, CasinoError::InvalidBetChoice);
            }
            // color: 0 = red, 1 = black
            1 => {
                require!(choice <= 1, CasinoError::InvalidBetChoice);
            }
            _ => return err!(CasinoError::InvalidBetType),
        }
        Ok(())
    }
}

#[derive(Accounts)]
pub struct RouletteResolveBet<'info> {
    #[account(mut, address = bet.player)]
    /// CHECK: Player validated against bet
    pub player: UncheckedAccount<'info>,
    /// CHECK: house authority; validated via PDA seeds and signatures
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
        seeds = [b"roulette_bet", player.key().as_ref(), bet.seed.to_le_bytes().as_ref()],
        bump = bet.bump
    )]
    pub bet: Account<'info, RouletteBet>,
    #[account(
        address = sysvar::instructions::ID @ CasinoError::InstructionSysvarNotFound,
    )]
    /// CHECK: instruction sysvar
    pub instruction_sysvar: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
}

impl<'info> RouletteResolveBet<'info> {
    pub fn resolve_bet(&mut self, sig: &[u8], bumps: &RouletteResolveBetBumps) -> Result<()> {
        let roll = Self::derive_roll(sig);
        let payout = self.calculate_payout(roll)?;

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

        msg!("signature pubkey: {}, the house pubkey is: {}", signature.public_key.unwrap(), self.house.key());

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

        msg!("all ed25519 passed");

        Ok(())
    }

    fn derive_roll(sig: &[u8]) -> u8 {
        let h = hash(sig).to_bytes();
        let mut half = [0u8; 16];
        half.copy_from_slice(&h[0..16]);
        let lower = u128::from_le_bytes(half);
        half.copy_from_slice(&h[16..32]);
        let upper = u128::from_le_bytes(half);
        ((lower.wrapping_add(upper).wrapping_rem(37)) as u8)
    }

    fn calculate_payout(&self, roll: u8) -> Result<u64> {
        let amount = self.bet.amount as u128;
        let edge = (BPS - HOUSE_EDGE_BPS as u64) as u128;
        let payout_multiplier: u128 = match self.bet.bet_type {
            0 => {
                // straight bet
                if roll == self.bet.choice {
                    36
                } else {
                    0
                }
            }
            1 => {
                // color: simple parity model, even = black (1), odd = red (0) except 0 loses
                if roll == 0 {
                    0
                } else {
                    let is_red = roll % 2 == 1;
                    let is_black = !is_red;
                    let player_red = self.bet.choice == 0;
                    let player_black = self.bet.choice == 1;
                    if (player_red && is_red) || (player_black && is_black) {
                        2
                    } else {
                        0
                    }
                }
            }
            _ => return err!(CasinoError::InvalidBetType),
        };

        if payout_multiplier == 0 {
            return Ok(0);
        }

        let payout = amount
            .checked_mul(payout_multiplier)
            .ok_or(CasinoError::Overflow)?
            .checked_mul(edge)
            .ok_or(CasinoError::Overflow)?
            .checked_div(BPS as u128)
            .ok_or(CasinoError::Overflow)? as u64;

        Ok(payout)
    }
}

#[derive(Accounts)]
pub struct RouletteRefundBet<'info> {
    #[account(mut)]
    pub player: Signer<'info>,
    /// CHECK: house authority; validated via PDA seeds and signatures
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
        seeds = [b"roulette_bet", vault.key().as_ref(), bet.seed.to_le_bytes().as_ref()],
        bump = bet.bump
    )]
    pub bet: Account<'info, RouletteBet>,
    pub system_program: Program<'info, System>,
}

impl<'info> RouletteRefundBet<'info> {
    pub fn refund_bet(&mut self, bumps: &RouletteRefundBetBumps) -> Result<()> {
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

