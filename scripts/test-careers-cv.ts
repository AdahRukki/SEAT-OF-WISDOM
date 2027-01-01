// node --import tsx --test scripts/test-careers-cv.ts
// The route runs on loopback with a fake database. Never use live applicant data.
import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import express from "express";

process.env.DOTENV_CONFIG_PATH = "/dev/null";
process.env.DATABASE_URL = "postgresql://127.0.0.1:1/test";
process.env.JWT_SECRET = "local-test-only";
delete process.env.RESEND_API_KEY;
delete process.env.REPLIT_CONNECTORS_HOSTNAME;
delete process.env.PRIVATE_OBJECT_DIR;

test("CV types need the corresponding file header", async () => {
  const { matchesCvHeader } = await import("../server/careers-cv");
  const samples = [
    ["application/pdf", "255044462d312e37"],
    ["application/msword", "d0cf11e0a1b11ae1"],
    ["application/vnd.openxmlformats-officedocument.wordprocessingml.document", "504b0304"],
    ["image/jpeg", "ffd8ffe0"],
    ["image/png", "89504e470d0a1a0a"],
  ];
  for (const [mimetype, header] of samples) {
    assert.ok(matchesCvHeader({ mimetype, buffer: Buffer.from(header, "hex") }));
    assert.ok(!matchesCvHeader({ mimetype, buffer: Buffer.from("plain text") }));
  }
  assert.ok(!matchesCvHeader({ mimetype: "image/jpeg", buffer: Buffer.from("%PDF-1.4") }));
});

test("the application and CV use one transaction and database errors release the phone limit", async (t) => {
  const { db } = await import("../server/db");
  const { registerRoutes } = await import("../server/routes");
  const { teacherApplications, teacherApplicationCvs } = await import("@shared/schema");
  const cv = Buffer.from("%PDF-1.4\n% Test only\n%%EOF");
  const id = "26cc08e2-f680-4a27-847d-6052171cc035";
  let transactions = 0;
  let fail = true;
  const tx = {
    insert(table: unknown) {
      assert.ok(table === teacherApplications || table === teacherApplicationCvs);
      return {
        values(row: Record<string, unknown>) {
          if (table === teacherApplications) {
            assert.ok(row.cvPath);
            assert.equal(row.content, undefined);
            return { returning: async () => [{ id }] };
          }
          assert.deepEqual(row, { applicationId: id, contentType: "application/pdf", content: cv });
          if (fail) throw new Error("simulated attachment write failure");
        },
      };
    },
  };
  t.mock.method(db, "transaction", async (fn: (arg: typeof tx) => Promise<unknown>) => {
    transactions++;
    return fn(tx);
  });
  t.mock.method(console, "error", () => {});
  const server = await registerRoutes(express());
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { server.close(); });
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const url = "http://127.0.0.1:" + address.port + "/api/public/careers";
  async function submit(bytes: Buffer) {
    const body = new FormData();
    const fields = { fullName: "Test only", phone: "08020000001", preferredBranch: "Bonsaac",
      position: "Primary Teacher", highestQualification: "NCE", confirmAccuracy: "true" };
    for (const [key, value] of Object.entries(fields)) body.append(key, value);
    body.append("cv", new Blob([new Uint8Array(bytes)], { type: "application/pdf" }), "test.pdf");
    return fetch(url, { method: "POST", body });
  }
  assert.equal((await submit(Buffer.from("invalid"))).status, 400);
  assert.equal(transactions, 0);
  for (let i = 0; i < 5; i++) {
    const rejected = await submit(cv);
    assert.equal(rejected.status, 500);
    assert.match((await rejected.json()).error, /could not save/i);
  }
  fail = false;
  const accepted = await submit(cv);
  assert.equal(accepted.status, 200);
  assert.equal((await accepted.json()).id, id);
  assert.equal(transactions, 6);
});
