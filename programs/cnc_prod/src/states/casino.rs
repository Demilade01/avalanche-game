use anchor_lang::prelude::*;

#[account]
#[derive(InitSpace)]
pub struct RouletteBet {
    pub player: Pubkey,
    pub seed: u128,
    pub slot: u64,
    pub amount: u64,
    /// Bet type: 0 = straight, 1 = color (0 red, 1 black)
    pub bet_type: u8,
    pub choice: u8,
    pub bump: u8,
}

impl RouletteBet {
    pub fn to_slice(&self) -> Vec<u8> {
        let mut s = self.player.to_bytes().to_vec();
        s.extend_from_slice(&self.seed.to_le_bytes());
        s.extend_from_slice(&self.slot.to_le_bytes());
        s.extend_from_slice(&self.amount.to_le_bytes());
        s.extend_from_slice(&[self.bet_type, self.choice, self.bump]);
        s
    }
}

#[account]
#[derive(InitSpace)]
pub struct CoinflipBet {
    pub player: Pubkey,
    pub seed: u128,
    pub slot: u64,
    pub amount: u64,
    /// 0 = heads, 1 = tails
    pub choice: u8,
    pub bump: u8,
}

impl CoinflipBet {
    pub fn to_slice(&self) -> Vec<u8> {
        let mut s = self.player.to_bytes().to_vec();
        s.extend_from_slice(&self.seed.to_le_bytes());
        s.extend_from_slice(&self.slot.to_le_bytes());
        s.extend_from_slice(&self.amount.to_le_bytes());
        s.extend_from_slice(&[self.choice, self.bump]);
        s
    }
}

#[account]
#[derive(InitSpace)]
pub struct SlotSpin {
    pub player: Pubkey,
    pub seed: u128,
    pub slot: u64,
    pub amount: u64,
    pub bump: u8,
}

impl SlotSpin {
    pub fn to_slice(&self) -> Vec<u8> {
        let mut s = self.player.to_bytes().to_vec();
        s.extend_from_slice(&self.seed.to_le_bytes());
        s.extend_from_slice(&self.slot.to_le_bytes());
        s.extend_from_slice(&self.amount.to_le_bytes());
        s.extend_from_slice(&[self.bump]);
        s
    }
}

#[account]
#[derive(InitSpace)]
pub struct AviatorBet {
    pub player: Pubkey,
    pub seed: u128,
    pub slot: u64,
    pub amount: u64,
    /// desired cashout multiplier in basis points (e.g. 15000 = 1.5x)
    pub target_multiplier_bps: u32,
    pub bump: u8,
}

impl AviatorBet {
    pub fn to_slice(&self) -> Vec<u8> {
        let mut s = self.player.to_bytes().to_vec();
        s.extend_from_slice(&self.seed.to_le_bytes());
        s.extend_from_slice(&self.slot.to_le_bytes());
        s.extend_from_slice(&self.amount.to_le_bytes());
        s.extend_from_slice(&self.target_multiplier_bps.to_le_bytes());
        s.extend_from_slice(&[self.bump]);
        s
    }
}