import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { updateNonAcademicRatingSchema } from "../../shared/schema";
import { validRecordedRating } from "../../shared/assessment-progress";

const full = {
  studentId: "00000000-0000-4000-8000-000000000001",
  classId: "class-SS1", term: "First Term", session: "2026/2027",
  attendancePunctuality: 2, neatnessOrganization: 3, respectPoliteness: 4,
  participationTeamwork: 5, responsibility: 2,
};
const traits = ["attendancePunctuality", "neatnessOrganization", "respectPoliteness", "participationTeamwork", "responsibility"] as const;

test("all five new rating fields accept only integer ratings 2 through 5", () => {
  for (const trait of traits) {
    for (const value of [2,3,4,5]) assert.equal(updateNonAcademicRatingSchema.safeParse({...full,[trait]:value}).success,true);
    for (const value of [null,undefined,0,1,2.5,6,"4"]) assert.equal(updateNonAcademicRatingSchema.safeParse({...full,[trait]:value}).success,false);
  }
});

test("historical rating 1 remains a valid recorded rating", () => {
  assert.equal(validRecordedRating({...full,responsibility:1}),true);
  assert.equal(updateNonAcademicRatingSchema.safeParse({...full,responsibility:1}).success,false);
});

test("rating validation applies before every authorized role's write", () => {
  const routes = readFileSync("server/routes.ts","utf8");
  const start = routes.indexOf("app.post('/api/admin/non-academic-ratings'");
  const end = routes.indexOf("// Admin/Teacher routes - Assessment management",start);
  assert.ok(start >= 0 && end > start);
  const route = routes.slice(start,end);
  assert.ok(route.includes("updateNonAcademicRatingSchema.extend"));
  assert.ok(route.indexOf("if (!input.success)") < route.indexOf("if (user.role === 'teacher')"));
  assert.ok(route.indexOf("if (!input.success)") < route.indexOf("storage.createOrUpdateNonAcademicRating"));
});

test("ratings interface uses mobile cards, four one-tap buttons and confirmed save navigation", () => {
  const source = readFileSync("client/src/components/teacher-grades-interface.tsx","utf8");
  assert.ok(source.includes("const RATING_OPTIONS = [2, 3, 4, 5]"));
  assert.ok(source.includes('data-testid="student-rating-editor"'));
  assert.ok(source.includes("hidden xl:block"));
  assert.ok(source.includes("Save & Next Student"));
  assert.ok(source.includes("Incomplete students only"));
  assert.ok(source.includes("result.studentId !== data.studentId"));
  assert.ok(source.includes('queryKey: ["/api/admin/assessment-progress"]'));
  assert.ok(source.indexOf("if (nextId) setSelections") > source.indexOf("onSuccess: (saved, variables)"));
});
