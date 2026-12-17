import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const source = readFileSync("client/src/pages/admin-dashboard.tsx", "utf8");
const start = source.indexOf('<Dialog open={isEditStudentDialogOpen}');
const end = source.indexOf("</Dialog>", start);
const editor = source.slice(start, end);
test("student editor contains five sections and a persistent footer outside its scrolling body", () => {
  for (const section of ["Personal", "Academic", "Contact", "Finance", "Account"]) assert.ok(editor.includes('studentEditSection === "' + section + '"'));
  assert.ok(editor.includes("h-[100dvh]"));
  assert.ok(editor.includes('data-testid="student-edit-scroll"'));
  assert.ok(editor.includes('data-testid="student-edit-footer"'));
  assert.ok(editor.indexOf('data-testid="student-edit-footer"') > editor.indexOf("</fieldset>"));
  assert.ok(editor.indexOf('htmlFor="lastName"') < editor.indexOf('htmlFor="firstName"'));
});
test("student editor preserves draft state, warns before discard, and submits only changed fields", () => {
  assert.ok(source.includes('studentEditBaseline.current = JSON.stringify'));
  assert.ok(source.includes('window.confirm("Discard unsaved student changes?")'));
  assert.ok(source.includes("const changedFields = Object.fromEntries"));
  assert.ok(source.includes('key !== "profileImage"'));
  assert.ok(source.includes("const { newPassword, ...processedData } = studentData"));
  assert.ok(editor.includes("!studentEditorDirty"));
});
test("student editor retains restricted status controls, student-type conversion and existing data", () => {
  assert.ok(editor.includes("user?.role === 'admin'"));
  assert.ok(editor.includes('data-testid="switch-student-active"'));
  assert.ok(editor.includes('data-testid="checkbox-mark-student-returning"'));
  assert.ok(editor.includes('data-testid="input-student-discount"'));
  assert.ok(editor.includes("Name") && editor.includes("Main Admin approval"));
  assert.ok(source.includes("delete processedData.isActive; delete processedData.status;"));
  assert.ok(editor.includes("Photo changes are saved immediately."));
});
