// Run with: node --import tsx --test scripts/test-careers-rate-limit.ts
import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import express from "express";
import { careersPhoneKey, careersSource, reserveCareersApplication } from "../server/careers-rate-limit";

test("only a local proxy supplies the last forwarded address", () => {
  assert.equal(careersSource("127.0.0.1", "192.0.2.1, 198.51.100.2"), "198.51.100.2");
  assert.equal(careersSource("::ffff:127.0.0.1", "2001:db8::1"), "2001:db8::1");
  assert.equal(careersSource("::1", "invalid"), "::1");
  assert.equal(careersSource("192.0.2.7", "198.51.100.2"), "192.0.2.7");
});

test("equivalent phone numbers share five slots, released on failure or expiry", (t) => {
  const forms = ["0801 234 5678", "2348012345678", "+234 (0)801-234-5678", "002348012345678", "8012345678"];
  const key = "08012345678";
  const now = t.mock.method(Date, "now", () => 0);
  for (const phone of forms) {
    assert.equal(careersPhoneKey(phone), key);
    assert.ok(reserveCareersApplication(careersPhoneKey(phone)).allowed);
  }
  now.mock.mockImplementation(() => 3_599_100);
  assert.deepEqual(reserveCareersApplication(key), { allowed: false, retryAfter: 1 });
  now.mock.mockImplementation(() => 3_600_000);
  for (let i = 0; i < 6; i++) {
    const reservation = reserveCareersApplication(key);
    assert.ok(reservation.allowed);
    reservation.release();
  }
});

test("one shared connection can submit distinct applications, while repeats are limited", async (t) => {
  // Only bind loopback. Disable environment file loading, email and external DB access.
  process.env.DOTENV_CONFIG_PATH = "/dev/null";
  process.env.DATABASE_URL = "postgresql://127.0.0.1:1/test";
  process.env.JWT_SECRET = "local-test-only";
  delete process.env.RESEND_API_KEY;
  delete process.env.REPLIT_CONNECTORS_HOSTNAME;
  const { db } = await import("../server/db");
  const { registerRoutes } = await import("../server/routes");
  const saved: string[] = [];
  let failSave = false;
  t.mock.method(db, "insert", () => ({
    values: ({ phone }: { phone: string }) => ({
      returning: async () => {
        if (failSave) throw new Error("Simulated save failure");
        saved.push(phone);
        return [{ id: String(saved.length) }];
      },
    }),
  }));
  t.mock.method(console, "error", () => {}); // Expected notification and save errors.
  const server = await registerRoutes(express());
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { server.close(); });
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const url = "http://127.0.0.1:" + address.port + "/api/public/careers";

  async function submit(phone: string, confirmAccuracy = "true") {
    const body = new FormData();
    const values = { fullName: "Test only", phone, confirmAccuracy, position: "Primary Teacher",
      preferredBranch: "Any Available Branch", highestQualification: "Other" };
    for (const [name, value] of Object.entries(values)) body.append(name, value);
    const res = await fetch(url, { method: "POST", body });
    return { status: res.status, retry: Number(res.headers.get("Retry-After")), body: await res.json() };
  }

  for (let i = 0; i < 10; i++) {
    assert.equal((await submit("0802000000" + i)).status, 200);
  }
  const phone = "08030000000";
  assert.equal((await submit(phone, "false")).status, 400);
  failSave = true;
  assert.equal((await submit(phone)).status, 500);
  failSave = false;
  const attempts = await Promise.all(Array.from({ length: 6 }, () => submit(phone)));
  assert.equal(attempts.filter(r => r.status === 200).length, 5);
  const rejected = attempts.find(r => r.status === 429);
  assert.ok(rejected && rejected.retry > 0 && rejected.retry <= 3600);
  assert.match(rejected.body.error, /phone number/);
  assert.equal((await submit("08040000000")).status, 200);
  assert.equal(saved.length, 16);
});
