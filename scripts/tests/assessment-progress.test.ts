import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { countRecordedStudents, validRecordedAttendance, validRecordedRating, aggregateProgress, progressCount } from "../../shared/assessment-progress";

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

test("ratings progress counts only saved complete ratings for unique roster members", () => {
  const full = { attendancePunctuality: 1, neatnessOrganization: 3, respectPoliteness: 5, participationTeamwork: 4, responsibility: 2 };
  const rows = [
    {studentId: "a", ...full}, {studentId: "a", ...full},
    {studentId: "b", ...full, responsibility: null},
    {studentId: "c", ...full, responsibility: 6},
    {studentId: "outside", ...full}
  ];
  assert.deepEqual(countRecordedStudents(new Set(["a", "b", "c", "d"]), rows, validRecordedRating), {saved: 1, expected: 4, percent: 25});
  assert.equal(validRecordedRating({...full, responsibility: 0}), false);
  assert.equal(validRecordedRating({...full, responsibility: 2.5}), false);
  assert.equal(validRecordedRating(full), true);
});
test("ratings appear in the API, dashboard totals and class completion filter", () => {
  const routes = readFileSync("server/routes.ts", "utf8");
  const page = readFileSync("client/src/components/academy-assessment-progress.tsx", "utf8");
  assert.ok(routes.includes("ratings: countRecordedStudents(ids, ratingRows.filter"));
  assert.ok(page.includes('label: "Ratings"'));
  assert.ok(page.includes('["Ratings",c.ratings ?? null]'));
  assert.ok(page.includes("c.ratings?.percent === 100"));
});
