import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";

const storage = readFileSync(new URL("../../server/storage.ts", import.meta.url), "utf8");
const routes = readFileSync(new URL("../../server/routes.ts", import.meta.url), "utf8");
const reports = readFileSync(new URL("../../server/report-card-versions.ts", import.meta.url), "utf8");
const start = storage.indexOf("  async removeSubjectFromClass(");
const end = storage.indexOf("\n  async getAllSchools()", start);
const removal = storage.slice(start, end);

test("class subject removal archives report inputs and never deletes assessments", () => {
  assert.ok(start >= 0 && end > start);
  assert.doesNotMatch(removal, /DELETE FROM assessments|db\.delete\(assessments\)|existingScore/);
  assert.match(removal, /DELETE FROM class_subjects WHERE class_id=\$1 AND subject_id=\$2/);
  assert.ok(removal.indexOf("await preserveSubjectReports") >= 0);
  assert.ok(removal.indexOf("await preserveSubjectReports") < removal.indexOf("DELETE FROM class_subjects"));
  assert.match(removal, /client\.query\("BEGIN"\)/);
  assert.match(removal, /client\.query\("COMMIT"\)/);
  assert.match(removal, /client\.query\("ROLLBACK"\)/);
});

test("single removal checks school ownership before modifying assignments", () => {
  const start = routes.indexOf("  // Remove subject from class without");
  const end = routes.indexOf("  // Update class ignore-attendance flag", start);
  assert.ok(start >= 0 && end > start);
  const route = routes.slice(start, end);
  const scope = route.indexOf("cls.schoolId !== actor.schoolId");
  assert.ok(scope >= 0 && scope < route.indexOf("await storage.removeSubjectFromClass"));
});

test("historical report issuance prefers archived subjects and scores", () => {
  assert.match(reports, /const classSubjects = preserved \? preserved\.subjects/);
  assert.match(reports, /const classScores = preserved\?\.scores \?\? liveClassScores/);
  assert.match(reports, /const scoreRows = preserved \? preserved\.scores\.filter/);
});
