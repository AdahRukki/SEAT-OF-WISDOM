import { DEFAULT_REPORT_LOGO } from "./report-card-template";

async function fetchWithTimeout(url: string): Promise<Response> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    return await fetch(url, { credentials: "same-origin", signal: controller.signal, cache: "default" });
  } finally { clearTimeout(timeout); }
}

async function imageData(url: string): Promise<string | null> {
  if (/^data:image\/(?:png|jpeg|webp|gif|bmp);base64,[A-Za-z0-9+/=]+$/i.test(url)) return url;
  try {
    const absolute = new URL(url, window.location.origin);
    if (!["http:", "https:"].includes(absolute.protocol)) return null;
    const response = await fetchWithTimeout(absolute.href);
    if (!response.ok) return null;
    const blob = await response.blob();
    if (!/^image\/(?:png|jpeg|webp|gif|bmp)$/i.test(blob.type) || !blob.size || blob.size > 8 * 1024 * 1024) return null;
    const data = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
    // A valid MIME header does not guarantee a decodable image.
    const image = new Image();
    image.src = data;
    await image.decode();
    return data;
  } catch { return null; }
}

/** Embed a repeated stamp once per export; the caller retains the original
 * URL on fetch/decode failure. Never persist student or school assets. */
export function resolveReportImage(url: string): Promise<string | null> {
  return imageData(url);
}

/** Resolve the same logo for sandboxed report previews and the A4 exporter.
 * Prefer the report's school logo, then the configured academy logo,
 * then the verified bundled public asset. Embed the raster as a data URL
 * so the sandbox does not require cross-origin image permission.
 */
export async function resolveReportLogo(preferred?: string | null): Promise<string> {
  if (preferred && preferred !== "/assets/academy-logo.png") {
    const embedded = await imageData(preferred);
    if (embedded) return embedded;
  }
  try {
    const response = await fetchWithTimeout("/api/logo");
    if (response.ok) {
      const config = await response.json();
      if (typeof config.logoUrl === "string" && config.logoUrl !== preferred) {
        const embedded = await imageData(config.logoUrl);
        if (embedded) return embedded;
      }
    }
  } catch { /* Use the shipped academy logo. */ }
  return (await imageData(DEFAULT_REPORT_LOGO)) || DEFAULT_REPORT_LOGO;
}
