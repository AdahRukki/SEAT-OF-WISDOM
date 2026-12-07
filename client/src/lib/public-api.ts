import { QueryClient } from "@tanstack/react-query";
import { fetchWithTimeout } from "./request";

// Public content must never attach a portal bearer token or enter its offline queue.
export async function publicRequest(url: string, options: { method?: string; body?: unknown; signal?: AbortSignal } = {}) {
  const response = await fetchWithTimeout(url, {
    method: options.method || "GET",
    credentials: "omit",
    signal: options.signal,
    headers: options.body === undefined ? undefined : { "Content-Type": "application/json" },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  if (!response.ok) {
    const message = await response.text();
    throw new Error(`${response.status}: ${message || response.statusText}`);
  }
  return response.json();
}

export const publicQueryClient = new QueryClient({
  defaultOptions: {
    queries: {
      queryFn: ({ queryKey, signal }) => publicRequest(String(queryKey[0]), { signal }),
      staleTime: 5 * 60_000,
      refetchOnWindowFocus: false,
      retry: false,
    },
    mutations: { retry: false },
  },
});
