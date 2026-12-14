import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { validAttendancePeriod, validTotalSchoolDays, attendanceTotalKey, readAttendanceTotal } from "../../shared/attendance-total";
test("global total is validated and scoped by academic period", () => {
  assert.equal(validAttendancePeriod("First Term", "2026/2027"), true);
  assert.equal(validAttendancePeriod("First Term", "2026/2028"), false);
  assert.equal(validAttendancePeriod("Other", "2026/2027"), false);
  for (const value of [0, 201, 65.5, "65", null]) assert.equal(validTotalSchoolDays(value), false);
  assert.equal(validTotalSchoolDays(65), true);
  assert.equal(readAttendanceTotal("65"), 65);
  assert.equal(readAttendanceTotal(undefined), null);
  assert.throws(() => readAttendanceTotal("0"));
  assert.notEqual(attendanceTotalKey("First Term", "2026/2027"), attendanceTotalKey("Second Term", "2026/2027"));
});
test("global total is main-admin-only and attendance writes respect it", () => {
  const routes = readFileSync("server/routes.ts", "utf8");
  const storage = readFileSync("server/storage.ts", "utf8");
  const component = readFileSync("client/src/components/attendance-management.tsx", "utf8");
  assert.match(routes, /app.put\("\/api\/admin\/attendance\/total-days", authenticate, requireMainAdmin/);
  assert.match(routes, /storage.upsertAttendance\(validatedData, user.role === "teacher"\)/);
  assert.match(storage, /attendanceData.totalDays !== total/);
  assert.match(storage, /requireAcademyTotal && total === null/);
  assert.match(storage, /pg_advisory_xact_lock/);
  assert.match(component, /readOnly=\{totalLocked\}/);
});
