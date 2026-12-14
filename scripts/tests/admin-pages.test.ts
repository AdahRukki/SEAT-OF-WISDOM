import test from 'node:test';
import assert from 'node:assert/strict';
import { ADMIN_PAGES, ADMIN_GROUPS, adminHomeHref, generalSchoolViewHref, selectedGeneralSchoolView, mobileAdminPages, permittedAdminPages, permittedAssessmentTabs, selectedAdminPage, adminPageHref, preserveAdminPage } from '../../client/src/lib/admin-pages';
import { TAB_PERMISSIONS } from '../../shared/permissions';

test('all existing pages retain their permissions and logical groups', () => {
  assert.deepEqual(ADMIN_PAGES.filter(page => page.id !== 'subjects').map(page => `tab_${page.id}`).sort(), TAB_PERMISSIONS.map(permission => permission.key).sort());
  assert.deepEqual([...ADMIN_GROUPS], ['Overview', 'Students', 'Academics', 'Finance', 'Administration']);
  assert.equal(permittedAdminPages('admin', []).length, 10);
  assert.equal(selectedAdminPage('?tab=subjects', 'admin', null), 'subjects');
  assert.equal(selectedAdminPage('?tab=subjects', 'sub-admin', ['tab_subjects']), null);
  assert.deepEqual(permittedAdminPages('sub-admin', null).map(page => page.id), ['students', 'scores', 'finance']);
  assert.deepEqual(permittedAdminPages('student', null), []);
});
test('direct links and changed permissions cannot select a forbidden page', () => {
  assert.equal(selectedAdminPage('?tab=finance', 'admin', null), 'finance');
  assert.equal(selectedAdminPage('?tab=reports', 'sub-admin', null), 'students');
  assert.equal(selectedAdminPage('?tab=activity', 'sub-admin', ['tab_activity']), 'activity');
  assert.equal(selectedAdminPage('?tab=students', 'sub-admin', ['tab_finance']), 'finance');
  assert.equal(selectedAdminPage('?tab=unknown', 'admin', null), 'overview');
  assert.equal(selectedAdminPage('?tab=finance', 'student', null), null);
});
test('school changes retain only the valid page, without stale class/student filters', () => {
  assert.equal(adminPageHref('/admin', 'finance', '?existing=yes'), '/admin?existing=yes&tab=finance');
  assert.equal(preserveAdminPage('/admin/school/new-school', '?tab=finance&classId=old&studentId=old'), '/admin/school/new-school?tab=finance');
  assert.equal(preserveAdminPage('/admin/school/new-school', '?tab=unknown'), '/admin/school/new-school');
});

test('mobile shortcuts stay in a predictable order and respect restricted accounts', () => {
  assert.deepEqual(mobileAdminPages('admin', []).map(page => page.id), ['students', 'scores', 'finance']);
  assert.deepEqual(mobileAdminPages('sub-admin', ['tab_finance']).map(page => page.id), ['finance']);
  assert.deepEqual(mobileAdminPages('sub-admin', ['tab_activity']), []);
  assert.deepEqual(mobileAdminPages('student', null), []);
});

test('assessment tabs retain independent permissions and legacy ratings links', () => {
  assert.deepEqual(permittedAssessmentTabs('admin', []).map(tab => tab.id), ['scores', 'ratings', 'attendance', 'comments']);
  assert.deepEqual(permittedAssessmentTabs('sub-admin', ['tab_grading']).map(tab => tab.id), ['ratings', 'attendance']);
  assert.deepEqual(permittedAssessmentTabs('sub-admin', ['tab_scores']).map(tab => tab.id), ['scores']);
  assert.deepEqual(permittedAssessmentTabs('sub-admin', ['tab_scores', 'report_comments_teacher_access']).map(tab => tab.id), ['scores', 'comments']);
  assert.deepEqual(permittedAssessmentTabs('teacher', ['report_comments_teacher_access']), []);
  assert.equal(selectedAdminPage('?tab=grading', 'sub-admin', ['tab_grading']), 'scores');
  assert.equal(selectedAdminPage('?tab=scores', 'sub-admin', ['tab_finance']), 'finance');
});

test('Home respects overview access and general school pages have dedicated destinations', () => {
  assert.equal(adminHomeHref('admin', []), '/admin/general');
  assert.equal(adminHomeHref('sub-admin', ['tab_overview']), '/admin?tab=overview');
  assert.equal(adminHomeHref('sub-admin', ['tab_scores']), '/admin?tab=home');
  assert.equal(selectedAdminPage('?tab=home', 'sub-admin', ['tab_scores']), null);
  assert.equal(selectedAdminPage('?tab=home', 'sub-admin', ['tab_overview']), 'overview');
  assert.equal(adminHomeHref('student', []), null);
  assert.equal(generalSchoolViewHref('progress'), '/admin/general?view=progress');
  assert.equal(selectedGeneralSchoolView('?view=attendance'), 'attendance');
  assert.equal(selectedGeneralSchoolView('?view=unknown'), 'home');
});
