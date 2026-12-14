import { hasPermission } from '@shared/permissions';
import { GENERAL_SCHOOL_PATH } from './admin-navigation';

export const ADMIN_GROUPS = ['Overview', 'Students', 'Academics', 'Finance', 'Administration'] as const;
export const ADMIN_PAGES = [
  { id: 'overview', label: 'School overview', group: 'Overview', icon: 'overview' },
  { id: 'students', label: 'Students', group: 'Students', icon: 'students' },
  { id: 'subjects', label: 'Subject management', group: 'Academics', icon: 'scores' },
  { id: 'scores', label: 'Academics', group: 'Academics', icon: 'scores' },
  { id: 'grading', label: 'Ratings', group: 'Academics', icon: 'grading' },
  { id: 'finance', label: 'Finance', group: 'Finance', icon: 'finance' },
  { id: 'reports', label: 'Report cards', group: 'Academics', icon: 'reports' },
  { id: 'users', label: 'Settings', group: 'Administration', icon: 'users' },
  { id: 'news', label: 'News & notifications', group: 'Administration', icon: 'news' },
  { id: 'inquiries', label: 'Inquiries', group: 'Administration', icon: 'inquiries' },
  { id: 'activity', label: 'Activity log', group: 'Administration', icon: 'activity' },
] as const;
export type AdminPage = typeof ADMIN_PAGES[number]['id'];

export function permittedAssessmentTabs(role: string | undefined, permissions: string[] | null | undefined) {
  const can = (permission: string) => hasPermission(role, permissions, permission);
  if (role !== 'admin' && role !== 'sub-admin') return [];
  return [
    { id: 'scores', label: 'Scores', allowed: can('tab_scores') },
    { id: 'ratings', label: 'Ratings', allowed: can('tab_grading') },
    { id: 'attendance', label: 'Attendance', allowed: can('tab_grading') },
    { id: 'comments', label: 'Comments', allowed: can('tab_scores') && can('report_comments_teacher_access') },
  ].filter(tab => tab.allowed);
}

export function permittedAdminPages(role: string | undefined, permissions: string[] | null | undefined) {
  return ADMIN_PAGES.filter(page => page.id === 'grading' ? false : page.id === 'scores' ? permittedAssessmentTabs(role, permissions).length > 0 : page.id === 'subjects' ? role === 'admin' : hasPermission(role, permissions, `tab_${page.id}`));
}

export function selectedAdminPage(search: string, role: string | undefined, permissions: string[] | null | undefined): AdminPage | null {
  const pages = permittedAdminPages(role, permissions);
  const requested = new URLSearchParams(search).get('tab');
  if (requested === 'home' && role === 'sub-admin') return pages.some(page => page.id === 'overview') ? 'overview' : null;
  return pages.find(page => page.id === (requested === 'grading' ? 'scores' : requested))?.id ?? pages[0]?.id ?? null;
}

export function adminPageHref(path: string, page: AdminPage, search = '') {
  const params = new URLSearchParams(search);
  params.set('tab', page);
  return `${path}?${params}`;
}

// Retain the requested page when a school is chosen, without copying another
// school's class, student or finance filters into the destination.
export function preserveAdminPage(path: string, search: string) {
  const requested = new URLSearchParams(search).get('tab');
  return ADMIN_PAGES.some(page => page.id === requested) ? `${path}?tab=${requested}` : path;
}

// Stable order and the same permission rules as the full navigation.
export function mobileAdminPages(role: string | undefined, permissions: string[] | null | undefined) {
  const allowed = permittedAdminPages(role, permissions);
  return ['students', 'scores', 'finance'].flatMap(id => allowed.filter(page => page.id === id));
}

export type GeneralSchoolView = 'home' | 'progress' | 'reports' | 'attendance';
export function selectedGeneralSchoolView(search: string): GeneralSchoolView {
  const view = new URLSearchParams(search).get('view');
  return view === 'progress' || view === 'reports' || view === 'attendance' ? view : 'home';
}
export function generalSchoolViewHref(view: GeneralSchoolView): string {
  return view === 'home' ? GENERAL_SCHOOL_PATH : `${GENERAL_SCHOOL_PATH}?view=${view}`;
}
export function adminHomeHref(role: string | undefined, permissions: string[] | null | undefined): string | null {
  if (role === 'admin') return GENERAL_SCHOOL_PATH;
  if (role === 'sub-admin') return hasPermission(role, permissions, 'tab_overview') ? '/admin?tab=overview' : '/admin?tab=home';
  return null;
}
