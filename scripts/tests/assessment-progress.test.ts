import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { countRecordedStudents, validRecordedAttendance, aggregateProgress, progressCount } from "../../shared/assessment-progress";

test("saved progress counts unique eligible students and valid zero attendance", () => {
  const rows = [
    { studentId: "a", totalDays: 65, presentDays: 0, absentDays: 65 },
    { studentId: "a", totalDays: 65, presentDays: 0, absentDays: 65 },
    { studentId: "b", totalDays: 60, presentDays: 60, absentDays: 0 },
    { studentId: "outside", totalDays: 65, presentDays: 65, absentDays: 0 },
  ];
  assert.deepEqual(countRecordedStudents(new Set(["a", "b", "c"]), rows, r => validRecordedAttendance(r, 65)), { saved: 1, expected: 3, percent: 33 });
  assert.equal(validRecordedAttendance(rows[1], null), true);
  assert.equal(validRecordedAttendance({totalDays:0, presentDays:0, absentDays:0}, null), false);
});
test("weighted aggregates exclude exempt classes and empty denominators", () => {
  assert.deepEqual(aggregateProgress([progressCount(1, 1), progressCount(0, 9), null]), { saved: 1, expected: 10, percent: 10 });
  assert.equal(aggregateProgress([null, progressCount(0, 0)]).expected, 0);
});
test("academy report is read only and main admin guarded", () => {
  const routes = readFileSync("server/routes.ts", "utf8");
  assert.match(routes, /app.get\('\/api\/admin\/assessment-progress', authenticate, requireMainAdmin/);
  assert.match(routes, /calculateClassScoreEntryProgress\(cls.id, term, session, school.id, academic, roster\)/);
  assert.match(routes, /validateReportCommentId\(row.teacherCommentId, classCode, 'teacher'\)/);
});
