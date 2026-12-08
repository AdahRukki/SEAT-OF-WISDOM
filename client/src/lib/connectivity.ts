// No independent health probes or global server state.
export function isTransportError(error: unknown, signal?: AbortSignal): boolean {
  return !signal?.aborted && (error instanceof TypeError || (error as Error | undefined)?.name === 'AbortError');
}

// Retry transient reads once, not authorization failures or expired deadlines.
export function retryRead(failureCount: number, error: unknown): boolean {
  if (failureCount >= 1 || (typeof navigator !== 'undefined' && navigator.onLine === false)) return false;
  return error instanceof TypeError || /^50[234]:/.test((error as Error | undefined)?.message || '');
}

// A cached fallback is not a fresh server response. React Query retains
// already loaded data on refresh failure; real offline reads remain available.
export function requireFreshRead(response: Response): void {
  if (response.headers.get('X-SOWA-Cached') === '1' &&
      (typeof navigator === 'undefined' || navigator.onLine !== false)) {
    throw new Error('503: Fresh data could not be loaded. Please retry.');
  }
}
