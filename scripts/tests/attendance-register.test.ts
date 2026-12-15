import test from "node:test";
import assert from "node:assert/strict";
import { parsePresentDays, savedAttendance, fillEmptyAttendance, attendanceDraftEntries, matchesAttendanceStudent } from "../../shared/attendance-register";
test("blank and invalid entries never become recorded zero; explicit zero is valid", () => {
  for (const value of [""," ","-1","1.5","66","abc","1e1"]) assert.equal(parsePresentDays(value,65),null);
  assert.equal(parsePresentDays("0",65),0);
  assert.equal(parsePresentDays("65",65),65);
});
test("fill empty keeps saved records and existing drafts", () => {
  const saved = savedAttendance([{studentId:"a",totalDays:65,presentDays:0,absentDays:65}],["a","b","c","d"],65);
  assert.deepEqual(fillEmptyAttendance({b:"60",c:""},["a","b","c","d"],saved,65),{b:"60",c:"65",d:"65"});
});
test("saved progress includes only eligible valid records", () => {
  const records = [{studentId:"a",totalDays:65,presentDays:0,absentDays:65},{studentId:"b",totalDays:60,presentDays:60,absentDays:0},{studentId:"outside",totalDays:65,presentDays:65,absentDays:0}];
  assert.equal(savedAttendance(records,["a","b"],65).size,1);
  assert.deepEqual(attendanceDraftEntries({a:"0",b:"",outside:"65"},["a","b"],65),[{studentId:"a",value:"0",presentDays:0},{studentId:"b",value:"",presentDays:null}]);
});

test("fill empty must not overwrite a saved but inconsistent attendance record", () => {
  const existing = new Map([["a", {studentId:"a",totalDays:60,presentDays:55,absentDays:5}]]);
  assert.deepEqual(fillEmptyAttendance({},["a","b"],existing,65),{b:"65"});
});

test("attendance search accepts name fragments, reordered names and student IDs", () => {
  const matches = (query: string) => matchesAttendanceStudent("Okeke Grace Chidinma", "SOWA/26/1234", query);
  for (const query of ["", "  ", "GRACE", "grace okeke", "  Chidinma   Grace ", "sowa/26/1234", "1234", "okeke 1234"]) assert.equal(matches(query), true, query);
  for (const query of ["Emmanuel", "9999", "Grace 9999"]) assert.equal(matches(query), false, query);
});
