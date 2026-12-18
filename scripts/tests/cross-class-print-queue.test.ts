import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { draftPrintKey, updateDraftPrintQueue, type DraftPrintEntry } from "../../shared/report-print-queue";

const entry=(classId:string,studentId:string,displayId:string):DraftPrintEntry=>({classId,studentId,displayId,name:studentId,className:classId});
test("queue keeps selections from multiple classes, deduplicates, sorts and supports removal",()=>{
 const a=entry("Basic 2","a","SOWA/0010"), b=entry("JSS 1","b","SOWA/0002"), c=entry("SS 3","c","SOWA/0005");
 const first=updateDraftPrintQueue([], [a],true);
 const combined=updateDraftPrintQueue(first,[b,c,b],true);
 assert.deepEqual(combined.map(x=>x.studentId),["b","c","a"]);
 assert.deepEqual(updateDraftPrintQueue(combined,[c],false).map(x=>x.studentId),["b","a"]);
 assert.deepEqual(first,[a]);
 assert.notEqual(draftPrintKey(a),draftPrintKey({...a,classId:"Other class"}));
});
test("draft export uses the queued class and generated selection spans the reporting period",()=>{
 const draft=readFileSync("client/src/components/draft-report-preview.tsx","utf8");
 const management=readFileSync("client/src/components/report-card-management.tsx","utf8");
 assert.ok(draft.includes("grouped.get(row.classId)"));
 assert.ok(draft.includes("classId, term, session, studentIds: group.map(row => row.studentId)"));
 assert.ok(draft.includes("orderReportBatch(rows.map(draftPrintKey)"));
 assert.ok(draft.includes("selectedRows.map(row=>row.classId)"));
 assert.ok(management.includes("const selectedPrintReports = periodReports.filter"));
 assert.ok(management.includes("JSON.stringify([user?.id,activeSchoolId,selectedTerm,selectedSession])"));
 assert.ok(management.includes("selectedRows={draftSelectedRows}"));
 assert.ok(management.includes("missingQueuedReports > 0"));
});
