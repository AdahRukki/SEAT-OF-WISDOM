import { apiRequest } from "./queryClient";
import { isTransportError } from "./connectivity";

// Export endpoints only read data. Never add them to the offline write queue.
// Give small snapshot requests time to finish on a slow link; retry one
// transient failure, but not an authorization/validation error.
export async function requestReportExport<T>(url: string, body?: unknown): Promise<T> {
  const offline = () => typeof navigator !== "undefined" && navigator.onLine === false;
  for (let attempt = 0; ; attempt++) {
    if (offline()) throw new Error("Connect to the internet to download current reports.");
    try {
      return await apiRequest(url, { method: body === undefined ? "GET" : "POST", body, readOnly: true, timeoutMs: 45000 });
    } catch (error) {
      const transient = isTransportError(error) || /^50[234]:/.test((error as Error)?.message || "");
      if (attempt || !transient || offline()) throw error;
      await new Promise(resolve => setTimeout(resolve, 500));
    }
  }
}
