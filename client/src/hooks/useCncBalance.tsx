/**
 * useCncBalance — DEPRECATED (Solana/CNC token removed)
 * Returns an empty stub so components don't crash.
 */
export function useCncBalance() {
  return { balance: null, decimals: 0, loading: false, error: null, refresh: () => { } };
}
