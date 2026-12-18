import { createHash } from "node:crypto";
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const SITE_ORIGIN = "https://seatofwisdomacademy.com";
export const REPORT_ASSET_PREFIX = SITE_ORIGIN + "/__report_pdf_asset/";
export class UnsupportedReportAssetError extends Error {}

/** Never use a user-controlled host/port or follow a redirect. Only the portal's
 * same-origin raster asset routes are read from the fixed loopback listener. */
export function reportAssetPath(value: string): string | null {
  try {
    if (/(?:^|\/)(?:\.{1,2})(?:\/|$)/.test(value) || /%(?:2f|5c|00|2e)/i.test(value) || value.includes("\\")) return null;
    const parsed = new URL(value, SITE_ORIGIN);
    if (!["https://seatofwisdomacademy.com", "https://www.seatofwisdomacademy.com"].includes(parsed.origin) || parsed.username || parsed.password) return null;
    const decoded = decodeURIComponent(parsed.pathname);
    if (decoded.includes("\\") || decoded.includes("\0") || decoded.split("/").some(part => part === ".." || part === ".") || decoded.startsWith("//")) return null;
    if (["/academy-logo.png", "/principal-stamp.png"].includes(decoded) ||
      ["/assets/", "/attached_assets/", "/objects/", "/public-objects/"].some(prefix => decoded.startsWith(prefix) && decoded.length > prefix.length)) {
      // Only simple paths, never encoded separators or query/fragment injection.
      if (/%(?:2f|5c|00|2e)/i.test(parsed.pathname)) return null;
      return parsed.pathname;
    }
  } catch { /* unsupported */ }
  return null;
}

export function rasterMime(bytes: Buffer): string | null {
  if (bytes.length < 12) return null;
  if (bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return "image/png";
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return "image/jpeg";
  if (bytes.toString("ascii",0,6) === "GIF87a" || bytes.toString("ascii",0,6) === "GIF89a") return "image/gif";
  if (bytes.toString("ascii",0,4) === "RIFF" && bytes.toString("ascii",8,12) === "WEBP") return "image/webp";
  if (bytes.toString("ascii",0,2) === "BM") return "image/bmp";
  return null;
}

async function readAsset(value: string, authorization: string | undefined, signal: AbortSignal): Promise<Buffer | null> {
  const embedded = /^data:image\/(?:png|jpeg|webp|gif|bmp);base64,([A-Za-z0-9+/=]+)$/i.exec(value);
  if (embedded) {
    if (embedded[1].length > MAX_IMAGE_BYTES * 4/3 + 4) throw new UnsupportedReportAssetError("A report image is too large for server rendering");
    const bytes = Buffer.from(embedded[1], "base64");
    return rasterMime(bytes) ? bytes : null;
  }
  const path = reportAssetPath(value);
  if (!path) throw new UnsupportedReportAssetError("A report image uses an external URL. Use the browser exporter for this batch.");
  const port = Number(process.env.PORT || 5000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new UnsupportedReportAssetError("Invalid portal port");
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal.aborted) abort();
  else signal.addEventListener("abort", abort, { once: true });
  const timeout = setTimeout(abort, 5000);
  try {
    const response = await fetch("http://127.0.0.1:" + port + path, {
      redirect: "error", signal: controller.signal,
      headers: authorization ? { Authorization: authorization } : {},
    });
    if (!response.ok || !response.body) { await response.body?.cancel(); return null; }
    if (Number(response.headers.get("content-length")) > MAX_IMAGE_BYTES) {
      await response.body.cancel();
      throw new UnsupportedReportAssetError("A report image is too large for server rendering");
    }
    const parts: Buffer[] = [];
    let size = 0;
    const reader = response.body.getReader();
    try {
      while (true) {
        const result = await reader.read();
        if (result.done) break;
        size += result.value.byteLength;
        if (size > MAX_IMAGE_BYTES) throw new UnsupportedReportAssetError("A report image is too large for server rendering");
        parts.push(Buffer.from(result.value));
      }
    } finally { await reader.cancel().catch(() => undefined); }
    const bytes = Buffer.concat(parts);
    return rasterMime(bytes) ? bytes : null;
  } catch (error) {
    if (error instanceof UnsupportedReportAssetError) throw error;
    if (signal.aborted) throw error;
    return null;
  } finally {
    clearTimeout(timeout);
    signal.removeEventListener("abort", abort);
  }
}

export function createReportAssetLoader(authorization: string | undefined, signal: AbortSignal) {
  const assets: Record<string,string> = Object.create(null);
  const cached = new Map<string, Promise<string | null>>();
  let totalBytes = 0;
  function load(value: string) {
    let pending = cached.get(value);
    if (!pending) {
      pending = (async () => {
        const bytes = await readAsset(value, authorization, signal);
        const mime = bytes && rasterMime(bytes);
        if (!bytes || !mime) return null;
        const key = REPORT_ASSET_PREFIX + createHash("sha256").update(bytes).digest("hex");
        if (!assets[key]) {
          totalBytes += bytes.length;
          if (totalBytes > 24 * 1024 * 1024) throw new UnsupportedReportAssetError("The combined report images exceed the server rendering limit");
          assets[key] = "data:" + mime + ";base64," + bytes.toString("base64");
        }
        return key;
      })();
      cached.set(value, pending);
    }
    return pending;
  }
  const required = async (value: string) => {
    const result = await load(value);
    if (!result) throw new UnsupportedReportAssetError("A report image could not be loaded. Use the browser exporter for this batch.");
    return result;
  };
  const logo = async (preferred: string | null | undefined, academyLogo: string | undefined) => {
    if (preferred && preferred !== "/assets/academy-logo.png") {
      const result = await load(preferred);
      if (result) return result;
    }
    if (academyLogo && academyLogo !== preferred) {
      const result = await load(academyLogo);
      if (result) return result;
    }
    return required("/academy-logo.png");
  };
  return { assets, required, logo };
}
