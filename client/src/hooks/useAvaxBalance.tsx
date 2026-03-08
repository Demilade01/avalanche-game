import { useAccount, useBalance } from 'wagmi';
import { formatEther } from 'viem';

/**
 * Returns the connected wallet's AVAX balance.
 * Replacement for the old useSolBalance Solana hook.
 */
export function useAvaxBalance() {
  const { address, isConnected } = useAccount();
  const { data, isLoading } = useBalance({ address, query: { enabled: isConnected } });

  return {
    balance: data ? parseFloat(formatEther(data.value)) : null,
    formatted: data ? formatEther(data.value) : '0',
    symbol: data?.symbol ?? 'AVAX',
    isLoading,
    isConnected,
  };
}
