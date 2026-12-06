export async function fetchWithTimeout(input: RequestInfo | URL, init: RequestInit = {}, timeoutMs = 15000): Promise<Response> {
  const controller = new AbortController();
  const abort = () => controller.abort(init.signal?.reason);
  if (init.signal?.aborted) abort();
  else init.signal?.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(() => controller.abort(new DOMException('Request timed out', 'AbortError')), timeoutMs);
  try {
    const response = await fetch(input, { ...init, cache: 'no-store', signal: controller.signal });
    // Keep the deadline alive through the body, not just response headers.
    // Otherwise a stalled JSON/207 response can hold the replay lock forever.
    const body = response.body ? await response.arrayBuffer() : null;
    return new Response(body, {status:response.status,statusText:response.statusText,headers:response.headers});
  } finally {
    clearTimeout(timer);
    init.signal?.removeEventListener('abort', abort);
  }
}
