import { isIP } from "node:net";
import type { RequestHandler } from "express";

// For a local Nginx proxy using $proxy_add_x_forwarded_for, the last
// address is its peer. Never use a forwarded address from a direct client.
export function careersSource(peer: string, forwarded?: string): string {
  if (peer === "127.0.0.1" || peer === "::1" || peer === "::ffff:127.0.0.1") {
    const last = forwarded?.split(",").pop()?.trim();
    if (last && isIP(last)) return last;
  }
  return peer;
}

// The key is only used for counting. Keep the original number in the inbox.
export function careersPhoneKey(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  const local = /^(?:(?:00)?234)?0?(\d{10})$/.exec(digits);
  return local ? "0" + local[1] : digits;
}

type Counter = { count: number; expires: number };

function fixedWindow(limit: number, duration: number) {
  const counters = new Map<string, Counter>();
  return (key: string) => {
    const now = Date.now();
    let counter = counters.get(key);
    if (!counter || counter.expires <= now) {
      const fresh = { count: 0, expires: now + duration };
      counters.set(key, fresh);
      // Drop inactive keys even if the applicant never submits again.
      setTimeout(() => {
        if (counters.get(key) === fresh) counters.delete(key);
      }, duration).unref();
      counter = fresh;
    }
    if (counter.count >= limit) {
      return { allowed: false as const, retryAfter: Math.ceil((counter.expires - now) / 1000) };
    }
    counter.count++;
    return { allowed: true as const, release: () => { counter.count--; } };
  };
}

// A short burst guard protects the upload handler. A shared connection
// should never determine an applicant's hourly allowance.
const takeRequest = fixedWindow(60, 60_000);
export const guardCareersTraffic: RequestHandler = (req, res, next) => {
  const source = careersSource(req.socket.remoteAddress || "unknown", req.get("X-Forwarded-For"));
  const attempt = takeRequest(source);
  if (attempt.allowed) return next();
  res.set("Retry-After", String(attempt.retryAfter)).status(429).json({
    error: "The application form is busy. Please try again in one minute.",
  });
};

export const reserveCareersApplication = fixedWindow(5, 60 * 60_000);
