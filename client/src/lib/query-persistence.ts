import type { QueryClient } from '@tanstack/react-query';

export const DATA_FRESHNESS_MS = 30_000;

// One in-memory query cache, owned by the current portal session.
// Do not hydrate, serialise or delete old read snapshots here. The service
// worker still provides its existing offline response fallback, and the
// separate durable write queue is not touched by read-cache changes.
export function bindUserQueryCache(client: QueryClient, initialUser: string | null) {
  let userId = initialUser;
  return (next: string | null) => {
    if (next === userId) return;
    const previousUser = userId;
    userId = next;
    // Preserve the newly verified auth observer when adopting the first
    // identity; never retain another user's queries on logout/account change.
    if (previousUser || !next) {
      void client.cancelQueries();
      client.clear();
    }
  };
}
