import { useReadContract, useWriteContract, useWaitForTransactionReceipt, useAccount } from 'wagmi';
import { parseEther, formatEther } from 'viem';

// ── Contract addresses (set in .env.local after deploy) ─────────────────────
export const COINFLIP_ADDRESS = (import.meta.env.VITE_COINFLIP_ADDRESS || '') as `0x${string}`;
export const AVIATOR_ADDRESS = (import.meta.env.VITE_AVIATOR_ADDRESS || '') as `0x${string}`;
export const ROULETTE_ADDRESS = (import.meta.env.VITE_ROULETTE_ADDRESS || '') as `0x${string}`;
export const SLOTS_ADDRESS = (import.meta.env.VITE_SLOTS_ADDRESS || '') as `0x${string}`;
export const VAULT_ADDRESS = (import.meta.env.VITE_CASINO_VAULT_ADDRESS || '') as `0x${string}`;
export const LP_ADDRESS = (import.meta.env.VITE_LIQUIDITY_POOL_ADDRESS || '') as `0x${string}`;
export const QUESTS_ADDRESS = (import.meta.env.VITE_PROPHECY_QUESTS_ADDRESS || '') as `0x${string}`;
export const FAITH_ADDRESS = (import.meta.env.VITE_FAITH_TOKEN_ADDRESS || '') as `0x${string}`;

// ── Minimal ABIs ─────────────────────────────────────────────────────────────
export const COINFLIP_ABI = [
  { name: 'placeBet', type: 'function', stateMutability: 'payable', inputs: [{ name: 'choice', type: 'uint8' }], outputs: [{ type: 'uint256' }] },
  { name: 'potentialPayout', type: 'function', stateMutability: 'pure', inputs: [{ name: 'amount', type: 'uint256' }], outputs: [{ type: 'uint256' }] },
  { name: 'MIN_BET', type: 'function', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] },
  { name: 'MAX_BET', type: 'function', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] },
  { name: 'BetPlaced', type: 'event', inputs: [{ name: 'requestId', type: 'uint256', indexed: true }, { name: 'player', type: 'address', indexed: true }, { name: 'choice', type: 'uint8', indexed: false }, { name: 'amount', type: 'uint256', indexed: false }] },
  { name: 'BetResolved', type: 'event', inputs: [{ name: 'requestId', type: 'uint256', indexed: true }, { name: 'player', type: 'address', indexed: true }, { name: 'result', type: 'uint8', indexed: false }, { name: 'won', type: 'bool', indexed: false }, { name: 'payout', type: 'uint256', indexed: false }] },
] as const;

export const AVIATOR_ABI = [
  { name: 'placeBet', type: 'function', stateMutability: 'payable', inputs: [{ name: 'targetMultiplierBps', type: 'uint32' }], outputs: [{ type: 'uint256' }] },
  { name: 'potentialPayout', type: 'function', stateMutability: 'pure', inputs: [{ name: 'amount', type: 'uint256' }, { name: 'targetBps', type: 'uint32' }], outputs: [{ type: 'uint256' }] },
  { name: 'MIN_BET', type: 'function', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] },
  { name: 'BetPlaced', type: 'event', inputs: [{ name: 'requestId', type: 'uint256', indexed: true }, { name: 'player', type: 'address', indexed: true }, { name: 'targetBps', type: 'uint32', indexed: false }, { name: 'amount', type: 'uint256', indexed: false }] },
  { name: 'BetResolved', type: 'event', inputs: [{ name: 'requestId', type: 'uint256', indexed: true }, { name: 'player', type: 'address', indexed: true }, { name: 'crashBps', type: 'uint32', indexed: false }, { name: 'won', type: 'bool', indexed: false }, { name: 'payout', type: 'uint256', indexed: false }] },
] as const;

export const ROULETTE_ABI = [
  { name: 'placeBet', type: 'function', stateMutability: 'payable', inputs: [{ name: 'betType', type: 'uint8' }, { name: 'choice', type: 'uint8' }], outputs: [{ type: 'uint256' }] },
  { name: 'MIN_BET', type: 'function', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] },
  { name: 'BetPlaced', type: 'event', inputs: [{ name: 'requestId', type: 'uint256', indexed: true }, { name: 'player', type: 'address', indexed: true }, { name: 'betType', type: 'uint8', indexed: false }, { name: 'choice', type: 'uint8', indexed: false }, { name: 'amount', type: 'uint256', indexed: false }] },
  { name: 'BetResolved', type: 'event', inputs: [{ name: 'requestId', type: 'uint256', indexed: true }, { name: 'player', type: 'address', indexed: true }, { name: 'result', type: 'uint8', indexed: false }, { name: 'won', type: 'bool', indexed: false }, { name: 'payout', type: 'uint256', indexed: false }] },
] as const;

export const SLOTS_ABI = [
  { name: 'placeBet', type: 'function', stateMutability: 'payable', inputs: [], outputs: [{ type: 'uint256' }] },
  { name: 'MIN_BET', type: 'function', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] },
  { name: 'BetPlaced', type: 'event', inputs: [{ name: 'requestId', type: 'uint256', indexed: true }, { name: 'player', type: 'address', indexed: true }, { name: 'amount', type: 'uint256', indexed: false }] },
  { name: 'BetResolved', type: 'event', inputs: [{ name: 'requestId', type: 'uint256', indexed: true }, { name: 'player', type: 'address', indexed: true }, { name: 'reels', type: 'uint8[3]', indexed: false }, { name: 'payout', type: 'uint256', indexed: false }] },
] as const;

export const VAULT_ABI = [
  { name: 'vaultBalance', type: 'function', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] },
  { name: 'getPlayerStats', type: 'function', stateMutability: 'view', inputs: [{ name: 'player', type: 'address' }], outputs: [{ components: [{ name: 'totalBets', type: 'uint256' }, { name: 'totalWins', type: 'uint256' }, { name: 'totalLosses', type: 'uint256' }, { name: 'totalVolume', type: 'uint256' }, { name: 'gamesPlayed', type: 'uint256' }, { name: 'loyaltyPoints', type: 'uint256' }], type: 'tuple' }] },
] as const;

export const LP_ABI = [
  { name: 'deposit', type: 'function', stateMutability: 'payable', inputs: [], outputs: [] },
  { name: 'withdraw', type: 'function', stateMutability: 'nonpayable', inputs: [{ name: 'lpAmount', type: 'uint256' }], outputs: [] },
  { name: 'stake', type: 'function', stateMutability: 'nonpayable', inputs: [{ name: 'amount', type: 'uint256' }, { name: 'periodIndex', type: 'uint8' }], outputs: [] },
  { name: 'unstake', type: 'function', stateMutability: 'nonpayable', inputs: [], outputs: [] },
  { name: 'balanceOf', type: 'function', stateMutability: 'view', inputs: [{ name: 'account', type: 'address' }], outputs: [{ type: 'uint256' }] },
  { name: 'pendingReward', type: 'function', stateMutability: 'view', inputs: [{ name: 'lp', type: 'address' }], outputs: [{ type: 'uint256' }] },
  { name: 'avaxPerLpToken', type: 'function', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] },
  { name: 'totalLiquidity', type: 'function', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] },
  { name: 'stakes', type: 'function', stateMutability: 'view', inputs: [{ name: 'lp', type: 'address' }], outputs: [{ components: [{ name: 'amount', type: 'uint256' }, { name: 'startTime', type: 'uint256' }, { name: 'endTime', type: 'uint256' }, { name: 'periodIndex', type: 'uint8' }, { name: 'rewardDebt', type: 'uint256' }], type: 'tuple' }] },
] as const;

export const QUESTS_ABI = [
  { name: 'createCampaign', type: 'function', stateMutability: 'payable', inputs: [{ name: 'title', type: 'string' }, { name: 'description', type: 'string' }, { name: 'questType', type: 'uint8' }, { name: 'maxParticipants', type: 'uint256' }, { name: 'durationSeconds', type: 'uint256' }], outputs: [{ type: 'uint256' }] },
  { name: 'joinQuest', type: 'function', stateMutability: 'nonpayable', inputs: [{ name: 'campaignId', type: 'uint256' }], outputs: [] },
  { name: 'getCampaign', type: 'function', stateMutability: 'view', inputs: [{ name: 'campaignId', type: 'uint256' }], outputs: [{ components: [{ name: 'creator', type: 'address' }, { name: 'title', type: 'string' }, { name: 'description', type: 'string' }, { name: 'questType', type: 'uint8' }, { name: 'rewardPool', type: 'uint256' }, { name: 'rewardPerPlayer', type: 'uint256' }, { name: 'maxParticipants', type: 'uint256' }, { name: 'participantCount', type: 'uint256' }, { name: 'startTime', type: 'uint256' }, { name: 'endTime', type: 'uint256' }, { name: 'active', type: 'bool' }], type: 'tuple' }] },
  { name: 'getParticipation', type: 'function', stateMutability: 'view', inputs: [{ name: 'campaignId', type: 'uint256' }, { name: 'player', type: 'address' }], outputs: [{ components: [{ name: 'joined', type: 'bool' }, { name: 'completed', type: 'bool' }, { name: 'completedAt', type: 'uint256' }], type: 'tuple' }] },
  { name: 'campaignCount', type: 'function', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint256' }] },
  { name: 'CampaignCreated', type: 'event', inputs: [{ name: 'id', type: 'uint256', indexed: true }, { name: 'creator', type: 'address', indexed: true }, { name: 'title', type: 'string', indexed: false }, { name: 'rewardPool', type: 'uint256', indexed: false }, { name: 'maxParticipants', type: 'uint256', indexed: false }] },
  { name: 'QuestCompleted', type: 'event', inputs: [{ name: 'campaignId', type: 'uint256', indexed: true }, { name: 'player', type: 'address', indexed: true }, { name: 'avaxReward', type: 'uint256', indexed: false }, { name: 'faithReward', type: 'uint256', indexed: false }] },
] as const;

export const FAITH_ABI = [
  { name: 'balanceOf', type: 'function', stateMutability: 'view', inputs: [{ name: 'account', type: 'address' }], outputs: [{ type: 'uint256' }] },
  { name: 'decimals', type: 'function', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint8' }] },
] as const;

// ── Nice-to-use helpers ───────────────────────────────────────────────────────
export { parseEther, formatEther };
