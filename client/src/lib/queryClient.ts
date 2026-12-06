import { QueryClient, QueryFunction, onlineManager } from "@tanstack/react-query";
import { bindUserQueryCache, DATA_FRESHNESS_MS } from './query-persistence';
import { getSessionUserId, clearSessionCredentials } from './offline-session';
import { fetchWithTimeout } from './request';
import { enqueueOperation, generateClientRequestId, processOfflineQueue } from "./offline-queue";

export class OfflineQueuedError extends Error {
  queued = true;
  constructor(message = "Saved offline — will retry when connected.") {
    super(message);
    this.name = "OfflineQueuedError";
  }
}

function isWriteMethod(method: string): boolean {
  const m = method.toUpperCase();
  return m === "POST" || m === "PUT" || m === "PATCH" || m === "DELETE";
}

async function throwIfResNotOk(res: Response) {
  if (!res.ok) {
    const text = (await res.text()) || res.statusText;
    throw new Error(`${res.status}: ${text}`);
  }
}

function dispatchOffline() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('app:api-offline'));
  }
}

function dispatchOnline() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('app:api-online'));
  }
}

// Detects the offline stub returned by the service worker (503 + JSON marker).
async function isOfflineStub(res: Response): Promise<boolean> {
  if (res.status !== 503) return false;
  try {
    const clone = res.clone();
    const data = await clone.json();
    return data && (data.offline === true || data.error === 'offline');
  } catch {
    return false;
  }
}

const clearAuthOnly = clearSessionCredentials;

export async function apiRequest(
  url: string,
  options?: {
    method?: string;
    body?: unknown;
  }
): Promise<any> {
  const method = options?.method || 'GET';
  const token = localStorage.getItem('auth_token');
  
  const isFormData = options?.body instanceof FormData;
  // Keep the same command key in the HTTP attempt and any offline replay.
  // An old withdrawal replay must not withdraw a subsequently readmitted child.
  const studentLifecycleWrite = method.toUpperCase() === 'PATCH' && /^\/api\/admin\/students\/[^/]+$/.test(url)
    || method.toUpperCase() === 'POST' && ['/api/admin/withdraw-students','/api/admin/promote-students','/api/admin/students/rollback-class'].includes(url);
  const requestBody = studentLifecycleWrite && !isFormData && options?.body && typeof options.body === 'object'
    ? { ...options.body, clientRequestId: (options.body as { clientRequestId?: string }).clientRequestId || generateClientRequestId() }
    : options?.body;
  const headers: Record<string, string> = {};
  
  if (!isFormData && options?.body) {
    headers["Content-Type"] = "application/json";
  }
  
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  let res: Response;
  try {
    res = await fetchWithTimeout(url, {
      method,
      headers,
      body: isFormData ? options!.body as FormData : (requestBody ? JSON.stringify(requestBody) : undefined),
      credentials: "include",
    });
  } catch (err) {
    if (err instanceof TypeError || (err as Error)?.name === "AbortError") {
      dispatchOffline();
      if (isWriteMethod(method) && !isFormData) {
        enqueueOperation(url, method, requestBody, 'generic');
        throw new OfflineQueuedError();
      }
    }
    throw err;
  }

  if (await isOfflineStub(res)) {
    dispatchOffline();
    if (isWriteMethod(method) && !isFormData) {
      enqueueOperation(url, method, requestBody, 'generic');
      throw new OfflineQueuedError();
    }
  } else if (res.ok) {
    dispatchOnline();
  }

  if (res.status === 401) {
    clearAuthOnly();
    window.location.href = '/portal/login?expired=1';
    throw new Error('401: Session expired - redirecting to login');
  }

  await throwIfResNotOk(res);
  return await res.json();
}

type UnauthorizedBehavior = "returnNull" | "throw";
export const getQueryFn: <T>(options: {
  on401: UnauthorizedBehavior;
}) => QueryFunction<T> =
  ({ on401: unauthorizedBehavior }) =>
  async ({ queryKey, signal }) => {
    const token = localStorage.getItem('auth_token');
    const headers: Record<string, string> = {};
    
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    let res: Response;
    try {
      res = await fetchWithTimeout(queryKey.join("") as string, {
        signal,
        headers,
        credentials: "include",
      });
    } catch (err) {
      // Only swallow genuine network/offline errors (TypeError: Failed to fetch).
      // Rethrow anything unexpected so real bugs are not silently hidden.
      if (err instanceof TypeError || (err as Error)?.name === "AbortError") {
        dispatchOffline();
        throw err;
      }
      throw err;
    }

    if (await isOfflineStub(res)) {
      dispatchOffline();
    } else if (res.ok) {
      dispatchOnline();
    }

    if (res.status === 401) {
      clearAuthOnly();
      
      if (unauthorizedBehavior === "returnNull") {
        setTimeout(() => {
          window.location.href = '/portal/login?expired=1';
        }, 100);
        return null;
      }
      
      window.location.href = '/portal/login?expired=1';
      throw new Error('401: Session expired - redirecting to login');
    }

    await throwIfResNotOk(res);
    return await res.json();
  };

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      queryFn: getQueryFn({ on401: "throw" }),
      // Poll only features that explicitly need live progress.
      refetchInterval: false,
      refetchIntervalInBackground: false,
      refetchOnReconnect: true,
      refetchOnWindowFocus: true,
      staleTime: DATA_FRESHNESS_MS,
      retry: false,
      gcTime: 10 * 60_000,
    },
    mutations: {
      retry: false,
    },
  },
});

// Stable metadata need not compete with live operational records.
for (const key of [
  '/api/admin/schools', '/api/admin/subjects', '/api/admin/academic-sessions',
  '/api/admin/academic-terms', '/api/admin/fee-types',
]) {
  queryClient.setQueryDefaults([key], {
    staleTime: 30 * 60_000,
    gcTime: 30 * 60_000,
    refetchOnWindowFocus: false,
  });
}

export const setQueryCacheUser = bindUserQueryCache(queryClient, getSessionUserId());

// Replays get the first network opportunity on reconnect. Mounted queries then
// refetch through React Query; failed local work remains queued for retry.
onlineManager.setEventListener(setOnline => {
  const online = () => { void processOfflineQueue().finally(() => setOnline(true)); };
  const offline = () => setOnline(false);
  window.addEventListener('online', online);
  window.addEventListener('offline', offline);
  return () => {
    window.removeEventListener('online', online);
    window.removeEventListener('offline', offline);
  };
});
