import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DEFAULT_SUB_ADMIN_PERMISSIONS, validatePermissions, validateTeacherPermissions } from "../../shared/permissions";
test("permissions live inside Edit User and reuse the main-admin-only endpoint", () => {
  const page = readFileSync("client/src/pages/user-management.tsx", "utf8");
  const edit = page.slice(page.indexOf("{/* Edit User Dialog */}"), page.indexOf("{/* Delete User Confirmation Dialog */}"));
  assert.match(edit, /data-testid="edit-user-permissions"/);
  assert.match(edit, /Save Permissions/);
  assert.match(edit, /permissionsDirty/);
  assert.match(page, /setPendingPermissions\(editablePermissions\(userData\)\)/);
  assert.match(page, /\/permissions`/);
  assert.doesNotMatch(page, /openManageAccess|setAccessUser/);
  assert.match(page, /!navigator.onLine \|\| !token/);
});
test("existing role-specific permission validation remains intact", () => {
  assert.deepEqual(validatePermissions(DEFAULT_SUB_ADMIN_PERMISSIONS), DEFAULT_SUB_ADMIN_PERMISSIONS);
  assert.throws(() => validatePermissions([]));
  assert.deepEqual(validateTeacherPermissions([]), []);
  assert.throws(() => validateTeacherPermissions(["tab_finance"]));
});
