import assert from "node:assert/strict";
import { test } from "node:test";
import { compareStudentIdNumbers } from "../../shared/student-id-order";
test("public student IDs sort numerically, with missing IDs last", () => {
  const ids = ["SOWA/0010", "", "SOWA/0002", "SOWA/0001"];
  assert.deepEqual(ids.sort(compareStudentIdNumbers), ["SOWA/0001", "SOWA/0002", "SOWA/0010", ""]);
  assert.ok(compareStudentIdNumbers("SOWA/26/0002", "SOWA/26/0010") < 0);
  assert.ok(compareStudentIdNumbers("SOWA/25/0100", "SOWA/26/0001") < 0);
});
