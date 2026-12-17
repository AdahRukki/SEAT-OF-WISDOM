import assert from "node:assert/strict";
import { test } from "node:test";
import { nextTermDateKey, validNextTermDate, readNextTermDate } from "../../shared/next-term-date";
test("resumption date is scoped by reporting term and session",()=>{
 assert.notEqual(nextTermDateKey("First Term","2026/2027"),nextTermDateKey("Second Term","2026/2027"));
 assert.notEqual(nextTermDateKey("First Term","2026/2027"),nextTermDateKey("First Term","2027/2028"));
});
test("resumption date requires a real ISO calendar date",()=>{
 assert.equal(readNextTermDate("2027-01-11"),"2027-01-11");
 assert.equal(readNextTermDate(null),null);
 for(const invalid of ["2027-02-30","11/01/2027","2027-13-01",""]) assert.equal(validNextTermDate(invalid),false);
});
