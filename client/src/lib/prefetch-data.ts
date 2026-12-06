import { QueryClient } from "@tanstack/react-query";

const PREFETCH_START = 'sowa:prefetch-start';
const PREFETCH_DONE = 'sowa:prefetch-done';

let _prefetchRunning = false;
export function isPrefetchRunning() { return _prefetchRunning; }

export function onPrefetchStart(cb: () => void) {
  const handler = () => cb();
  window.addEventListener(PREFETCH_START, handler);
  return () => window.removeEventListener(PREFETCH_START, handler);
}

export function onPrefetchDone(cb: () => void) {
  const handler = () => cb();
  window.addEventListener(PREFETCH_DONE, handler);
  return () => window.removeEventListener(PREFETCH_DONE, handler);
}

export interface PrefetchUserInfo {
  role: string;
  schoolId?: string | null;
}

// Warm only previously visited queries for the selected school. Reconnection
// never walks all schools/classes or invents query keys with mismatched scopes.
export async function prefetchAllData(queryClient: QueryClient, userInfo: PrefetchUserInfo): Promise<void> {
  if (_prefetchRunning || !navigator.onLine) return;
  _prefetchRunning = true;
  window.dispatchEvent(new Event(PREFETCH_START));
  try {
    const selectedSchool = window.location.pathname.match(/\/admin\/school\/([^/?]+)/)?.[1] || userInfo.schoolId;
    const inactive = queryClient.getQueryCache().getAll().filter(query => {
      if (query.isActive() || !query.isStaleByTime(30_000) || !query.options.queryFn) return false;
      const serialized = JSON.stringify(query.queryKey);
      if (serialized.includes('/api/auth/')) return false;
      const scopedIds = serialized.match(/[0-9a-f]{8}-[0-9a-f-]{27,}/gi) || [];
      return selectedSchool ? !scopedIds.length || scopedIds.every(id => id === selectedSchool) : !scopedIds.length;
    });
    for (const query of inactive) {
      if (!navigator.onLine) break;
      await queryClient.refetchQueries({ queryKey: query.queryKey, exact: true, type: 'inactive' });
    }
  } finally {
    _prefetchRunning = false;
    window.dispatchEvent(new Event(PREFETCH_DONE));
  }
}
