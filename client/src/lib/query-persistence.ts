import { dehydrate, hydrate, defaultShouldDehydrateQuery, type QueryClient } from '@tanstack/react-query';

export const DATA_FRESHNESS_MS = 30_000;
const SCHEMA = 'sowa-private-v4';
const MAX_PERSISTED_QUERIES = 24;
const MAX_PERSISTED_CHARS = 1_000_000;
const build = import.meta.env.VITE_APP_BUILD_ID || 'development';

// Synchronous hydration avoids restoring user A after a late asynchronous
// restore races with a switch to user B. No anonymous private cache is restored.
export function bindUserQueryCache(client: QueryClient, initialUser: string | null) {
  let userId: string | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const key = (id: string) => `${SCHEMA}:${id}`;
  const flush = () => {
    if (!userId) return;
    try {
      const state = dehydrate(client, {
        shouldDehydrateMutation: () => false, // pending writes live in the separate queue
        shouldDehydrateQuery: query => defaultShouldDehydrateQuery(query)
          && query.queryKey[0] !== '/api/auth/me'
          && !(typeof query.queryKey[0] === 'string' && query.queryKey[0].startsWith('/api/admin/analytics/')),
      });
      // Keep only recent visited reads within a bounded storage budget.
      const recent = state.queries.sort((a, b) => b.state.dataUpdatedAt - a.state.dataUpdatedAt);
      const queries: typeof state.queries = [];
      let chars = 0;
      for (const query of recent) {
        if (queries.length >= MAX_PERSISTED_QUERIES) break;
        const size = JSON.stringify(query).length;
        if (chars + size > MAX_PERSISTED_CHARS) continue;
        queries.push(query);
        chars += size;
      }
      localStorage.setItem(key(userId), JSON.stringify({ build, savedAt: Date.now(), state: { ...state, queries } }));
    } catch { /* Storage can be unavailable/full; online work still works. */ }
  };
  const setUser = (next: string | null) => {
    if (next === userId) return;
    clearTimeout(timer);
    flush();
    const previousUser = userId;
    userId = null;
    // An anonymous boot restores no private data. Adopting the identity just
    // verified by /auth/me must not detach its already mounted query observers.
    if (previousUser || !next) {
      void client.cancelQueries();
      client.clear();
    }
    userId = next;
    if (!next) return;
    try {
      const cached = JSON.parse(localStorage.getItem(key(next)) || 'null');
      if (cached?.build === build && Date.now() - cached.savedAt < 86_400_000) hydrate(client, cached.state);
      else localStorage.removeItem(key(next));
    } catch { localStorage.removeItem(key(next)); }
  };
  // Remove the old shared read cache only. Pending local work is separate.
  try { localStorage.removeItem('sowa_query_cache'); } catch { /* unavailable */ }
  setUser(initialUser);
  client.getQueryCache().subscribe(() => {
    clearTimeout(timer);
    if (userId) timer = setTimeout(flush, 1000);
  });
  if (typeof window !== 'undefined') window.addEventListener('pagehide', flush);
  return setUser;
}
