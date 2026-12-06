import type { QueryClient } from '@tanstack/react-query';
import { processOfflineQueue, getPendingCount } from './offline-queue';

export function startBackgroundSync(client: QueryClient, prefetch?: () => Promise<void>) {
  let running = false, stopped = false, lastRun = 0;
  let apiWasOffline = !navigator.onLine;
  const run = async () => {
    if (stopped || running || !navigator.onLine || Date.now() - lastRun < 2000) return;
    running = true;
    lastRun = Date.now();
    try {
      await processOfflineQueue();
      if (stopped) return;
      await client.invalidateQueries({ refetchType: 'active' });
      if (!stopped && prefetch) await prefetch();
    } finally { running = false; }
  };
  const trigger = () => { void run().catch(error => console.warn('Background sync will retry', error)); };
  const onFocus = () => { if (getPendingCount()) trigger(); };
  const onVisibility = () => { if (document.visibilityState === 'visible') onFocus(); };
  const onApiOffline = () => { apiWasOffline = true; };
  const onApiOnline = () => {
    if (apiWasOffline) { apiWasOffline = false; trigger(); }
  };
  window.addEventListener('online', trigger);
  window.addEventListener('focus', onFocus);
  window.addEventListener('app:api-online', onApiOnline);
  window.addEventListener('app:api-offline', onApiOffline);
  document.addEventListener('visibilitychange', onVisibility);
  const timer = setInterval(() => { if (getPendingCount()) trigger(); }, 10000);
  trigger();
  return () => {
    stopped = true;
    clearInterval(timer);
    window.removeEventListener('online', trigger);
    window.removeEventListener('focus', onFocus);
    window.removeEventListener('app:api-online', onApiOnline);
    window.removeEventListener('app:api-offline', onApiOffline);
    document.removeEventListener('visibilitychange', onVisibility);
  };
}
