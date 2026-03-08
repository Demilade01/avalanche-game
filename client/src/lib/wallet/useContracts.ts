import { useWriteContract, useWaitForTransactionReceipt, useAccount, useWatchContractEvent } from 'wagmi';
import { parseEther } from 'viem';
import { useState, useCallback } from 'react';
import {
  COINFLIP_ADDRESS, COINFLIP_ABI,
  AVIATOR_ADDRESS, AVIATOR_ABI,
  ROULETTE_ADDRESS, ROULETTE_ABI,
  SLOTS_ADDRESS, SLOTS_ABI,
  VAULT_ADDRESS, VAULT_ABI,
  LP_ADDRESS, LP_ABI,
  QUESTS_ADDRESS, QUESTS_ABI,
  FAITH_ADDRESS, FAITH_ABI,
} from './contracts';
import { useReadContract } from 'wagmi';

// ── Types ─────────────────────────────────────────────────────────────────────
export type BetStatus = 'idle' | 'placing' | 'waiting_vrf' | 'resolved';

interface BetResult {
  won: boolean;
  payout: bigint;
  requestId: bigint;
}

// ── CoinFlip Hook ─────────────────────────────────────────────────────────────
export function useCoinFlip() {
  const { address } = useAccount();
  const [status, setStatus] = useState<BetStatus>('idle');
  const [result, setResult] = useState<BetResult | null>(null);
  const [lastRequestId, setLastRequestId] = useState<bigint | null>(null);

  const { writeContractAsync } = useWriteContract();

  const placeBet = useCallback(async (choice: 0 | 1, amountEther: string) => {
    setStatus('placing');
    setResult(null);
    try {
      const hash = await writeContractAsync({
        address: COINFLIP_ADDRESS,
        abi: COINFLIP_ABI,
        functionName: 'placeBet',
        args: [choice],
        value: parseEther(amountEther),
      });
      setStatus('waiting_vrf');
      return hash;
    } catch (e) {
      setStatus('idle');
      throw e;
    }
  }, [writeContractAsync]);

  // Watch for BetResolved event from this player
  useWatchContractEvent({
    address: COINFLIP_ADDRESS,
    abi: COINFLIP_ABI,
    eventName: 'BetResolved',
    onLogs(logs) {
      const mine = logs.find((l: any) => l.args?.player?.toLowerCase() === address?.toLowerCase());
      if (mine) {
        setResult({ won: mine.args.won!, payout: mine.args.payout!, requestId: mine.args.requestId! });
        setStatus('resolved');
      }
    },
  });

  return { placeBet, status, result, resetBet: () => { setStatus('idle'); setResult(null); } };
}

// ── Aviator Hook ──────────────────────────────────────────────────────────────
export function useAviator() {
  const { address } = useAccount();
  const [status, setStatus] = useState<BetStatus>('idle');
  const [result, setResult] = useState<{ won: boolean; crashBps: number; payout: bigint } | null>(null);

  const { writeContractAsync } = useWriteContract();

  const placeBet = useCallback(async (targetMultiplierBps: number, amountEther: string) => {
    setStatus('placing');
    setResult(null);
    try {
      const hash = await writeContractAsync({
        address: AVIATOR_ADDRESS,
        abi: AVIATOR_ABI,
        functionName: 'placeBet',
        args: [targetMultiplierBps],
        value: parseEther(amountEther),
      });
      setStatus('waiting_vrf');
      return hash;
    } catch (e) {
      setStatus('idle');
      throw e;
    }
  }, [writeContractAsync]);

  useWatchContractEvent({
    address: AVIATOR_ADDRESS,
    abi: AVIATOR_ABI,
    eventName: 'BetResolved',
    onLogs(logs) {
      const mine = logs.find((l: any) => l.args?.player?.toLowerCase() === address?.toLowerCase());
      if (mine) {
        setResult({ won: mine.args.won!, crashBps: Number(mine.args.crashBps!), payout: mine.args.payout! });
        setStatus('resolved');
      }
    },
  });

  return { placeBet, status, result, resetBet: () => { setStatus('idle'); setResult(null); } };
}

// ── Roulette Hook ─────────────────────────────────────────────────────────────
export function useRoulette() {
  const { address } = useAccount();
  const [status, setStatus] = useState<BetStatus>('idle');
  const [result, setResult] = useState<{ won: boolean; number: number; payout: bigint } | null>(null);

  const { writeContractAsync } = useWriteContract();

  const placeBet = useCallback(async (betType: number, choice: number, amountEther: string) => {
    setStatus('placing');
    setResult(null);
    try {
      const hash = await writeContractAsync({
        address: ROULETTE_ADDRESS,
        abi: ROULETTE_ABI,
        functionName: 'placeBet',
        args: [betType, choice],
        value: parseEther(amountEther),
      });
      setStatus('waiting_vrf');
      return hash;
    } catch (e) {
      setStatus('idle');
      throw e;
    }
  }, [writeContractAsync]);

  useWatchContractEvent({
    address: ROULETTE_ADDRESS,
    abi: ROULETTE_ABI,
    eventName: 'BetResolved',
    onLogs(logs) {
      const mine = logs.find((l: any) => l.args?.player?.toLowerCase() === address?.toLowerCase());
      if (mine) {
        setResult({ won: mine.args.won!, number: Number(mine.args.result!), payout: mine.args.payout! });
        setStatus('resolved');
      }
    },
  });

  return { placeBet, status, result, resetBet: () => { setStatus('idle'); setResult(null); } };
}

// ── Slots Hook ────────────────────────────────────────────────────────────────
export function useSlots() {
  const { address } = useAccount();
  const [status, setStatus] = useState<BetStatus>('idle');
  const [result, setResult] = useState<{ reels: number[]; payout: bigint } | null>(null);

  const { writeContractAsync } = useWriteContract();

  const placeBet = useCallback(async (amountEther: string) => {
    setStatus('placing');
    setResult(null);
    try {
      const hash = await writeContractAsync({
        address: SLOTS_ADDRESS,
        abi: SLOTS_ABI,
        functionName: 'placeBet',
        value: parseEther(amountEther),
      });
      setStatus('waiting_vrf');
      return hash;
    } catch (e) {
      setStatus('idle');
      throw e;
    }
  }, [writeContractAsync]);

  useWatchContractEvent({
    address: SLOTS_ADDRESS,
    abi: SLOTS_ABI,
    eventName: 'BetResolved',
    onLogs(logs) {
      const mine = logs.find((l: any) => l.args?.player?.toLowerCase() === address?.toLowerCase());
      if (mine) {
        setResult({ reels: Array.from(mine.args.reels as number[]), payout: mine.args.payout! });
        setStatus('resolved');
      }
    },
  });

  return { placeBet, status, result, resetBet: () => { setStatus('idle'); setResult(null); } };
}

// ── Vault Stats Hook ──────────────────────────────────────────────────────────
export function usePlayerStats() {
  const { address } = useAccount();
  const { data: stats, refetch } = useReadContract({
    address: VAULT_ADDRESS,
    abi: VAULT_ABI,
    functionName: 'getPlayerStats',
    args: [address!],
    query: { enabled: !!address },
  });
  return { stats, refetch };
}

// ── Liquidity Pool Hooks ──────────────────────────────────────────────────────
export function useLiquidityPool() {
  const { address } = useAccount();
  const { writeContractAsync } = useWriteContract();

  const { data: lpBalance } = useReadContract({
    address: LP_ADDRESS, abi: LP_ABI, functionName: 'balanceOf',
    args: [address!], query: { enabled: !!address },
  });
  const { data: pendingReward } = useReadContract({
    address: LP_ADDRESS, abi: LP_ABI, functionName: 'pendingReward',
    args: [address!], query: { enabled: !!address },
  });
  const { data: stake } = useReadContract({
    address: LP_ADDRESS, abi: LP_ABI, functionName: 'stakes',
    args: [address!], query: { enabled: !!address },
  });
  const { data: totalLiquidity } = useReadContract({
    address: LP_ADDRESS, abi: LP_ABI, functionName: 'totalLiquidity', query: { enabled: true },
  });

  const deposit = (amountEther: string) => writeContractAsync({ address: LP_ADDRESS, abi: LP_ABI, functionName: 'deposit', value: parseEther(amountEther) });
  const withdraw = (lpAmount: bigint) => writeContractAsync({ address: LP_ADDRESS, abi: LP_ABI, functionName: 'withdraw', args: [lpAmount] });
  const stakeLP = (amount: bigint, period: number) => writeContractAsync({ address: LP_ADDRESS, abi: LP_ABI, functionName: 'stake', args: [amount, period] });
  const unstake = () => writeContractAsync({ address: LP_ADDRESS, abi: LP_ABI, functionName: 'unstake' });

  return { lpBalance, pendingReward, stake, totalLiquidity, deposit, withdraw, stakeLP, unstake };
}

// ── Quests Hook ───────────────────────────────────────────────────────────────
export function useQuests() {
  const { address } = useAccount();
  const { writeContractAsync } = useWriteContract();

  const { data: campaignCount } = useReadContract({
    address: QUESTS_ADDRESS, abi: QUESTS_ABI, functionName: 'campaignCount', query: { enabled: true },
  });

  const createCampaign = (title: string, desc: string, type: number, maxP: number, duration: number, rewardEther: string) =>
    writeContractAsync({ address: QUESTS_ADDRESS, abi: QUESTS_ABI, functionName: 'createCampaign', args: [title, desc, type, BigInt(maxP), BigInt(duration)], value: parseEther(rewardEther) });

  const joinQuest = (id: bigint) =>
    writeContractAsync({ address: QUESTS_ADDRESS, abi: QUESTS_ABI, functionName: 'joinQuest', args: [id] });

  return { campaignCount, createCampaign, joinQuest };
}

// ── FAITH Token Balance Hook ──────────────────────────────────────────────────
export function useFaithBalance() {
  const { address } = useAccount();
  const { data: balance, refetch } = useReadContract({
    address: FAITH_ADDRESS, abi: FAITH_ABI, functionName: 'balanceOf',
    args: [address!], query: { enabled: !!address },
  });
  return { balance, refetch };
}
