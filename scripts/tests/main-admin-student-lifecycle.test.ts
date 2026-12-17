import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { hasPermission, validatePermissions, FEATURE_PERMISSIONS } from "../../shared/permissions";
test("student deletion is main-admin only, including previously granted permissions", () => {
  assert.equal(hasPermission("sub-admin", ["tab_students", "students_delete"], "students_delete"), false);
  assert.equal(hasPermission("admin", [], "students_delete"), true);
  assert.deepEqual(validatePermissions(["tab_students", "students_delete"]), ["tab_students"]);
  assert.ok(!FEATURE_PERMISSIONS.some(p => p.key === "students_delete"));
});
test("student lifecycle routes guard all known account deactivation and deletion paths", () => {
  const routes = readFileSync("server/routes.ts", "utf8");
  assert.ok(routes.includes("app.post('/api/admin/students/deactivate-batch', authenticate, requireMainAdmin"));
  assert.ok(routes.includes("app.post('/api/admin/withdraw-students', authenticate, requireMainAdmin"));
  assert.ok(routes.includes("updateData.isActive !== undefined || updateData.status !== undefined"));
  assert.ok(routes.includes("user.role === 'student' && actor.role !== 'admin'"));
  assert.equal((routes.match(/existingUser\.role === 'student' && req\.body\.isActive !== undefined/g) ?? []).length, 2);
  assert.ok(routes.includes("user.role !== 'admin' && nextClassId === 'graduated'"));
  assert.ok(routes.includes("promotions.some(p => p?.nextClassId === 'graduated')"));
});
test("ordinary sub-admin edits omit status while destructive dialogs are main-admin only", () => {
  const page = readFileSync("client/src/pages/admin-dashboard.tsx", "utf8");
  assert.ok(page.includes("delete processedData.isActive; delete processedData.status;"));
  assert.ok(page.includes("user?.role === 'admin' && selectedStudentsForClassChange.size > 0"));
  assert.ok(page.includes('open={user?.role === "admin" && isDeleteStudentDialogOpen}'));
  assert.ok(page.includes('open={user?.role === "admin" && !!deactivationSelection}'));
});
