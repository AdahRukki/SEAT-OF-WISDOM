import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { getSuggestedPrincipalOption, validateReportCommentId } from "../../shared/report-comment-policy";
test("every supported class receives an automatic principal remark for valid averages",()=>{
 for (const code of ["PG","N1","N2","N3","KG1","KG2","KG3","B1","B2","B3","B4","B5","B6","J1","J2","J3","S1","S2","S3"]) {
  for (const average of [0,39.99,40,50,60,70,80,90,100]) {
   const suggestion=getSuggestedPrincipalOption(code,average,"student-123");
   assert.ok(suggestion?.text, code+":"+average);
   assert.equal(validateReportCommentId(suggestion.id,code,"principal")?.id,suggestion.id);
  }
 }
});
test("automatic comments preserve overrides and do not block early-years reports",()=>{
 const versions=readFileSync("server/report-card-versions.ts","utf8");
 const storage=readFileSync("server/storage.ts","utf8");
 assert.ok(versions.includes("principalComment: chosenPrincipal?.text || suggestedPrincipal?.text"));
 assert.ok(!versions.includes("Select a developmental principal remark"));
 assert.ok(!storage.includes("Principal's developmental remark"));
 assert.ok(storage.includes("Class Teacher's Comment"));
});
test("validation tab is read-only, auto-refreshing and generation runs fresh validation",()=>{
 const source=readFileSync("client/src/components/report-card-management.tsx","utf8");
 assert.ok(source.includes('activeTab === "validate"'));
 assert.ok(source.includes("refetchInterval:60000"));
 assert.ok(source.includes('await apiRequest("/api/admin/validate-report-data-bulk",{method:"POST",body})'));
 assert.ok(!source.includes("onClick={handleValidateEntireSchool}"));
 assert.ok(!source.includes("onClick={handleValidateAll}"));
});
