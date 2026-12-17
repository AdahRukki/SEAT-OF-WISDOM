import assert from "node:assert/strict";
import { test } from "node:test";
import { matchesStudentDisplayNameOrId } from "../../shared/student-name";
test("batch report search accepts partial names, any name order and student IDs", () => {
  const matches = (query: string) => matchesStudentDisplayNameOrId("Okeke Divine Grace", "SOWA/26/0007", query);
  for (const query of ["", "div", "GRACE OKEKE", "0007", "sowa/26", "divine 0007"]) assert.equal(matches(query), true);
  assert.equal(matches("0008"), false);
  assert.equal(matches("okeke michael"), false);
});
