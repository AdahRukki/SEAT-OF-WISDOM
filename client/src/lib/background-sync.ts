import type { QueryClient } from '@tanstack/react-query';
import { processOfflineQueue, getPendingCount, addSyncListener, type SyncStatus } from './offline-queue';

// The queue owns write retries. Normal reads are handled by React Query.
// Mark affected cached queries stale on successful replay; only mounted
// observers fetch immediately. Unknown write types use a safe broad fallback.
export function replayQueryPrefixes(url: string): string[] | null {
  const path = url.split('?')[0];
  if (path === '/api/admin/scores/bulk-update' || path.startsWith('/api/admin/assessments') || path.startsWith('/api/teacher/assessments')) {
    return ['/api/admin/assessments', '/api/admin/score-entry/', '/api/admin/report', '/api/student/', '/api/teacher/assessments', '/api/admin/analytics/', '/api/admin/activity'];
  }
  if (path.startsWith('/api/payments/')) {
    return ['/api/payments/', '/api/admin/financial-summary', '/api/admin/payment-broadsheet', '/api/admin/student-fees', '/api/admin/analytics/', '/api/student/', '/api/admin/activity'];
  }
  return null;
}

export function startBackgroundSync(client: QueryClient) {
  let running = false, stopped = false;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let apiWasOffline = false;

  const schedule = () => {
    clearTimeout(retry);
    if (!stopped && navigator.onLine && getPendingCount()) retry = setTimeout(trigger, 10000);
  };
  const run = async () => {
    if (stopped || running || !navigator.onLine || !getPendingCount()) return;
    running = true;
    clearTimeout(retry);
    try { await processOfflineQueue(); }
    finally { running = false; schedule(); }
  };
  function trigger() { void run().catch(error => console.warn('Pending write retry failed', error)); }
  const refresh = (prefixes: string[] | null) => {
    void client.invalidateQueries({
      refetchType: 'active',
      predicate: query => {
        const key = String(query.queryKey[0]);
        return key !== '/api/auth/me' && (prefixes === null || prefixes.some(prefix => key.startsWith(prefix)));
      },
    }, { cancelRefetch: false }).catch(error => console.warn('Refresh after sync failed', error));
  };
  const onSync = (status: SyncStatus) => {
    if (stopped) return;
    if (status.justSynced && status.succeededOps?.length) {
      const groups = status.succeededOps.map(op => replayQueryPrefixes(op.url));
      refresh(groups.some(group => group === null) ? null : [...new Set(groups.flatMap(group => group || []))]);
    }
    // Queue changes and completion drive retries; no idle polling.
    schedule();
  };
  const unsubscribe = addSyncListener(onSync);
  const onFocus = () => { if (getPendingCount()) trigger(); };
  const onApiOffline = () => { apiWasOffline = true; };
  const onApiOnline = () => {
    if (!apiWasOffline) return;
    apiWasOffline = false;
    // A recovered server may have failed active reads even while Wi-Fi was on.
    refresh(null);
    trigger();
  };
  const onOnline = () => { apiWasOffline = false; trigger(); };
  const onOffline = () => { clearTimeout(retry); };
  const onStorage = (event: StorageEvent) => {
    if (event.key === 'sowa_offline_queue') schedule();
  };
  window.addEventListener('online', onOnline);
  window.addEventListener('offline', onOffline);
  window.addEventListener('focus', onFocus);
  window.addEventListener('storage', onStorage);
  window.addEventListener('app:api-online', onApiOnline);
  window.addEventListener('app:api-offline', onApiOffline);
  // Login with no pending work makes no extra requests.
  trigger();
  return () => {
    stopped = true;
    clearTimeout(retry);
    unsubscribe();
    window.removeEventListener('online', onOnline);
    window.removeEventListener('offline', onOffline);
    window.removeEventListener('focus', onFocus);
    window.removeEventListener('storage', onStorage);
    window.removeEventListener('app:api-online', onApiOnline);
    window.removeEventListener('app:api-offline', onApiOffline);
  };
}
