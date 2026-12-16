import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { getEffectivePermissions, hasPermission, validateTeacherPermissions, validatePermissions } from "../../shared/permissions";

const comments = "report_comments_teacher_access";
const attendance = "teacher_attendance_access";
test("teacher access is opt-in and independent", () => {
  assert.deepEqual(getEffectivePermissions("teacher", null), []);
  assert.equal(hasPermission("teacher", [comments], comments), true);
  assert.equal(hasPermission("teacher", [comments], attendance), false);
  assert.equal(hasPermission("teacher", [attendance], comments), false);
  assert.equal(hasPermission("teacher", [], attendance), false);
});
test("teacher grants cannot open admin features and may all be revoked", () => {
  assert.deepEqual(validateTeacherPermissions([comments, attendance, comments]), [comments, attendance]);
  assert.deepEqual(validateTeacherPermissions([]), []);
  for (const value of [null, "tab_finance", ["tab_finance"], [1], ["tab_users"], ["tab_reports"]]) {
    assert.throws(() => validateTeacherPermissions(value));
  }
  assert.deepEqual(getEffectivePermissions("teacher", ["tab_finance", "tab_users", comments]), [comments]);
  assert.equal(hasPermission("teacher", ["tab_users"], "tab_users"), false);
  assert.equal(hasPermission("student", [comments, attendance], comments), false);
  assert.equal(hasPermission("sub-admin", null, comments), false);
  assert.equal(hasPermission("admin", null, comments), true);
  assert.throws(() => validatePermissions([]));
});
test("existing teacher dashboard reuses report comment selector and attendance manager", () => {
  const source = readFileSync("client/src/pages/teacher-dashboard.tsx", "utf8");
  assert.match(source, /<ReportCommentSelector[\s\S]*?mode="teacher"/);
  assert.match(source, /<AttendanceManagement[\s\S]*?teacherContext=/);
});
test("login uses a single 30 second deadline and does not expose native abort error", () => {
  const source = readFileSync("client/src/hooks/use-auth.tsx", "utf8");
  const login = source.slice(source.indexOf("const loginMutation"), source.indexOf("onSuccess:", source.indexOf("const loginMutation")));
  assert.match(login, /fetchWithTimeout\('\/api\/auth\/login'/);
  assert.match(login, /}, 30000\)/);
  assert.doesNotMatch(login, /new AbortController|8000/);
  assert.match(login, /The server is taking longer than expected/);
  assert.match(login, /err\?\.name !== 'AbortError' && err\?\.name !== 'TypeError'/);
});

test("bulk teacher report access is main-admin only and updates only teacher permissions", () => {
  const routes = readFileSync("server/routes.ts", "utf8");
  const start = routes.indexOf("app.post('/api/admin/teachers/enable-report-access'");
  assert.ok(start >= 0);
  const route = routes.slice(start, routes.indexOf("// Create sub-admin", start));
  assert.match(route, /authenticate, requireMainAdmin/);
  assert.match(route, /validateTeacherPermissions\(\["report_comments_teacher_access", "teacher_attendance_access"\]\)/);
  assert.match(route, /\.set\(\{ permissions \}\)\s*\.where\(eq\(users.role, 'teacher'\)\)/);
  assert.match(route, /await logActivity/);
  const page = readFileSync("client/src/components/enable-all-teacher-report-access-button.tsx", "utf8");
  assert.match(page, /fetchWithTimeout\('\/api\/admin\/teachers\/enable-report-access'/);
  assert.match(page, /onClick=\{\(\) => enableAllTeacherReportAccess.mutate\(\)\}/);
});

test("main administrators have a single central user management screen", () => {
  const dashboard = readFileSync("client/src/pages/admin-dashboard.tsx", "utf8");
  const page = readFileSync("client/src/pages/user-management.tsx", "utf8");
  const button = readFileSync("client/src/components/enable-all-teacher-report-access-button.tsx", "utf8");
  assert.doesNotMatch(dashboard, /<EnableAllTeacherReportAccessButton\b/);
  assert.match(dashboard, /navigate\('\/users'\)/);
  assert.match(dashboard, /user\?\.role === 'sub-admin' && <>/);
  assert.match(page, /data-testid="add-user"/);
  assert.match(page, /openEditUser\(user\)/);
  assert.match(page, /data-testid="edit-user-permissions"/);
  assert.match(page, /data-testid="button-save-access"/);
  assert.doesNotMatch(page, /openManageAccess\(/);
  assert.equal((page.match(/<EnableAllTeacherReportAccessButton\b/g) || []).length, 1);
  assert.match(page, /<EnableAllTeacherReportAccessButton\b/);
  assert.match(button, /user\?\.role !== "admin"/);
});

test("teacher bottom navigation separates existing score, attendance and comment views", () => {
  const page = readFileSync("client/src/pages/teacher-dashboard.tsx", "utf8");
  assert.match(page, /data-testid="teacher-bottom-navigation"/);
  assert.match(page, /fixed inset-x-0 bottom-0/);
  for (const tab of ["scores", "attendance", "comments", "ratings"]) {
    assert.ok(page.includes('hidden={activeTab !== "' + tab + '"}'));
  }
  assert.match(page, /canEnterAttendance = hasPermission\(user\?\.role, user\?\.permissions, "teacher_attendance_access"\)/);
  assert.match(page, /canSelectComments = hasPermission\(user\?\.role, user\?\.permissions, "report_comments_teacher_access"\)/);
  assert.equal((page.match(/aria-label="Assigned class"/g) || []).length, 1);
});

 test("teacher ratings and comments use one grant with class and period enforcement", () => {
  const page = readFileSync("client/src/pages/teacher-dashboard.tsx", "utf8");
  const routes = readFileSync("server/routes.ts", "utf8");
  const permission = readFileSync("shared/permissions.ts", "utf8");
  const grades = readFileSync("client/src/components/teacher-grades-interface.tsx", "utf8");
  assert.match(page, /canSelectComments && <section hidden=\{activeTab !== "ratings"\}/);
  assert.match(page, /canSelectComments && <section hidden=\{activeTab !== "comments"\}/);
  assert.match(page, /<TeacherGradesInterface[^>]*teacherMode/);
  assert.match(permission, /key: "report_comments_teacher_access", label: "Allow Teacher Ratings & Comments"/);
  assert.match(routes, /non-academic-ratings\/:classId\/:term\/:session', authenticate, requireRatingsAccess/);
  assert.match(routes, /non-academic-ratings', authenticate, requireRatingsAccess/);
  assert.match(routes, /canTeacherAccessClassPeriod\(actor, classId, term, session, 'report_comments_teacher_access'\)/);
  assert.match(routes, /canTeacherAccessClassPeriod\(user, ratingData.classId, ratingData.term, ratingData.session, 'report_comments_teacher_access'\)/);
  assert.match(grades, /teacherMode \? `\/api\/teacher\/students/);
  assert.match(grades, /fetchWithTimeout\('\/api\/admin\/non-academic-ratings'/);
});
