import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { hasPermission, getEffectivePermissions, validatePermissions, FEATURE_PERMISSIONS } from "../../shared/permissions";

test("student deletion is never available to sub-admins even with legacy grants", () => {
  const permissions = ["tab_students", "tab_users", "students_delete"];
  assert.equal(hasPermission("sub-admin", permissions, "students_delete"), false);
  assert.equal(hasPermission("admin", [], "students_delete"), true);
  assert.deepEqual(getEffectivePermissions("sub-admin", permissions), ["tab_students","tab_users"]);
  assert.deepEqual(validatePermissions(permissions), ["tab_students","tab_users"]);
  assert.equal(FEATURE_PERMISSIONS.some(p => p.key === "students_delete"), false);
});
test("all direct student status and deletion routes enforce main-admin access before writes", () => {
  const routes = readFileSync("server/routes.ts", "utf8");
  assert.ok(routes.includes("app.post('/api/admin/students/deactivate-batch', authenticate, requireMainAdmin"));
  assert.ok(routes.includes("app.post('/api/admin/withdraw-students', authenticate, requireMainAdmin"));
  for (const method of ["put","patch"]) {
    const start = routes.indexOf("app." + method + "('/api/admin/users/:id'");
    const end = routes.indexOf("\n  });",start);
    assert.ok(start >= 0 && end > start);
    const route = routes.slice(start,end);
    assert.ok(route.includes("existingUser.role === 'student' && Object.prototype.hasOwnProperty.call(req.body, 'isActive')"));
    assert.ok(route.indexOf("Only the Main Admin can change student account status.") < route.indexOf("storage.updateUserProfile"));
  }
  const start = routes.indexOf("app.delete('/api/admin/users/:id'");
  const deletion = routes.slice(start,routes.indexOf("\n  });",start));
  assert.ok(deletion.includes("user.role === 'student' && actor.role !== 'admin'"));
  assert.ok(deletion.indexOf("Only the Main Admin can delete students.") < deletion.indexOf("storage.deleteUser"));
  const editStart = routes.indexOf("app.patch('/api/admin/students/:id'");
  const edit = routes.slice(editStart,routes.indexOf("\n  });",editStart));
  assert.ok(edit.includes("Object.prototype.hasOwnProperty.call(updateData, 'isActive')"));
  assert.ok(edit.includes("Object.prototype.hasOwnProperty.call(updateData, 'status')"));
  assert.ok(edit.indexOf("Only the Main Admin can change student account or enrolment status.") < edit.indexOf("storage.updateStudent"));
});
test("student edit omits protected fields and administrative actions are role gated", () => {
  const ui = readFileSync("client/src/pages/admin-dashboard.tsx","utf8");
  assert.ok(ui.includes("delete processedData.isActive;"));
  assert.ok(ui.includes("delete processedData.status;"));
  assert.ok(ui.includes("<Dialog open={user?.role === 'admin' && !!deactivationSelection}"));
  assert.ok(ui.includes("<Dialog open={user?.role === 'admin' && isDeleteStudentDialogOpen}"));
  assert.ok(ui.includes("{user?.role === 'admin' ? <Switch"));
});
