import { fetchWithTimeout } from './request';

// One shared, throttled probe. A failed request (or a cached response) is
// evidence to check connectivity, not proof that the browser is offline.
let unavailable = false;
let pending: Promise<void> | undefined;
let lastProbeAt = -Infinity;
let generation = 0;
const PROBE_COOLDOWN_MS = 3000;

export function getServerUnavailable(): boolean { return unavailable; }

function emit(name: string) {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(name));
}

function setUnavailable(next: boolean) {
  if (unavailable === next) return;
  unavailable = next;
  emit('app:server-status');
  if (next) emit('app:api-offline');
}

function browserOnline() {
  return typeof navigator === 'undefined' || navigator.onLine !== false;
}

function serverReached() {
  generation++;
  setUnavailable(false);
  emit('app:api-online');
}

export function checkServerConnectivity(): Promise<void> {
  if (typeof window === 'undefined' || !browserOnline()) return Promise.resolve();
  if (pending) return pending;
  if (Date.now() - lastProbeAt < PROBE_COOLDOWN_MS) return Promise.resolve();
  lastProbeAt = Date.now();
  const startedAtGeneration = generation;
  pending = (async () => {
    try {
      // No authorization header and a unique URL prevent older service workers
      // or intermediary caches from supplying a stale authenticated response.
      const response = await fetchWithTimeout('/api/health?t=' + Date.now(), {
        credentials: 'omit', cache: 'no-store',
      }, 5000);
      if (!response.ok || response.headers.get('X-SOWA-Cached') === '1') throw new Error('Health unavailable');
      const value = await response.json();
      if (value?.ok !== true || value?.service !== 'sowa') throw new Error('Invalid health response');
      if (browserOnline()) serverReached();
    } catch {
      // A newer live response wins over an older failed probe.
      if (generation === startedAtGeneration && browserOnline()) setUnavailable(true);
    } finally {
      pending = undefined;
    }
  })();
  return pending;
}

export function reportApiFailure() {
  if (!browserOnline()) {
    emit('app:api-offline');
    return;
  }
  void checkServerConnectivity();
}

export function reportApiResponse(response: Response, offlineStub = false) {
  if (offlineStub || response.headers.get('X-SOWA-Cached') === '1'
      || [502, 503, 504].includes(response.status)) {
    reportApiFailure();
  } else if (browserOnline()) {
    // Even a validation/auth error confirms the server is reachable.
    serverReached();
  }
}

// An aborted caller is cancelling obsolete work, not reporting a network fault.
export function shouldCheckConnectivity(error: unknown, signal?: AbortSignal): boolean {
  return !signal?.aborted && (error instanceof TypeError || (error as Error | undefined)?.name === 'AbortError');
}
