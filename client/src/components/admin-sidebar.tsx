import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation, useSearch } from 'wouter';
import { useQuery } from '@tanstack/react-query';
import { BookOpen, Building2, ClipboardCheck, FileText, History, Inbox, LayoutDashboard, Menu, MoreHorizontal, PanelLeftClose, PanelLeftOpen, Settings, Users, Wallet, Bell, House, ChartNoAxesColumnIncreasing, CalendarCheck } from 'lucide-react';
import { useAuth } from '@/hooks/use-auth';
import { adminHomeHref, adminPageHref, generalSchoolViewHref, mobileAdminPages, permittedAdminPages, selectedAdminPage, selectedGeneralSchoolView } from '@/lib/admin-pages';
import { GENERAL_SCHOOL_PATH, SCHOOL_SELECTION_PATH } from '@/lib/admin-navigation';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

const icons = { overview: LayoutDashboard, students: Users, scores: BookOpen, grading: ClipboardCheck, finance: Wallet, reports: FileText, users: Settings, news: Bell, inquiries: Inbox, activity: History };
type Preferences = { collapsed: boolean };
const NavigationContext = createContext<((trigger: HTMLButtonElement) => void) | null>(null);

function readPreferences(key: string): Preferences {
  try {
    const value = JSON.parse(localStorage.getItem(key) || '{}');
    return { collapsed: value?.collapsed === true };
  } catch { return { collapsed: false }; }
}

export function AdminMenuButton() {
  const openNavigation = useContext(NavigationContext);
  if (!openNavigation) return null;
  return <Button variant="outline" className="h-11 shrink-0 gap-1.5 px-2 lg:hidden" aria-label="Open navigation" aria-haspopup="dialog"
    onClick={event => openNavigation(event.currentTarget)}><Menu className="h-5 w-5" aria-hidden="true" /><span>Menu</span></Button>;
}

// Keep the shell mounted across routes so drawer focus and preferences survive
// navigation. Authentication and route/school guards remain in their existing pages.
export default function AdminSidebar({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [path] = useLocation();
  if (!user || !['admin', 'sub-admin'].includes(user.role) || path === '/login') return <>{children}</>;
  return <SidebarLayout key={user.id} user={user}>{children}</SidebarLayout>;
}

function SidebarLayout({ user, children }: { user: NonNullable<ReturnType<typeof useAuth>['user']>; children: ReactNode }) {
  const [path] = useLocation();
  const search = useSearch();
  const key = `sowa:admin-navigation:${user.id}`;
  const [preferences, setPreferences] = useState(() => readPreferences(key));
  const [open, setOpen] = useState(false);
  const navigationClose = useRef(false);
  const menuTrigger = useRef<HTMLButtonElement | null>(null);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const content = useRef<HTMLDivElement>(null);
  const branch = path.startsWith('/admin/school/');
  const dashboard = branch || user.role === 'sub-admin' && (path === '/' || path === '/admin');
  const activePage = path === "/admin/subjects" ? "subjects" : dashboard ? selectedAdminPage(search, user.role, user.permissions) : null;
  const general = user.role === 'admin' && ['/', '/admin', GENERAL_SCHOOL_PATH].includes(path);
  const generalView = selectedGeneralSchoolView(search);
  const homeActive = general && generalView === 'home' || user.role === 'sub-admin' && dashboard && (activePage === 'overview' || new URLSearchParams(search).get('tab') === 'home' && activePage === null);
  const activeKey = `${path}?${search}`;
  const pages = permittedAdminPages(user.role, user.permissions);
  const quickPages = mobileAdminPages(user.role, user.permissions);
  const homeHref = adminHomeHref(user.role, user.permissions);
  const schoolPath = branch ? path : user.role === 'admin' ? SCHOOL_SELECTION_PATH : '/admin';
  const requestedPage = path === SCHOOL_SELECTION_PATH ? new URLSearchParams(search).get('tab') : activePage;
  const primary = [
    ...(homeHref ? [{ id: 'home', label: 'Home', href: homeHref, Icon: House, active: homeActive }] : []),
    ...quickPages.map(page => ({ id: page.id, label: page.label, href: adminPageHref(schoolPath, page.id), Icon: icons[page.icon], active: requestedPage === page.id })),
  ];
  const moreActive = !primary.some(page => page.active);
  // Observe the dashboard's existing request cache; do not issue an additional
  // request or expose a different school's pending student notifications.
  const schoolId = branch ? path.slice('/admin/school/'.length) : user.schoolId || '';
  const { data: nameChanges = [] } = useQuery<unknown[]>({
    queryKey: ['/api/admin/name-change-requests', 'pending', schoolId],
    enabled: false,
  });
  const pendingNames = user.role === 'admin' && dashboard && Array.isArray(nameChanges) ? nameChanges.length : 0;

  useEffect(() => {
    try { localStorage.setItem(key, JSON.stringify(preferences)); } catch { /* Private browsing must not block navigation. */ }
  }, [key, preferences]);

  useEffect(() => {
    // A link, browser Back/Forward, or a school change must never leave a drawer
    // overlay obscuring the next page.
    setOpen(false);
  }, [activeKey]);

  useEffect(() => {
    const media = window.matchMedia('(min-width: 1024px)');
    const close = () => setOpen(false);
    media.addEventListener('change', close);
    return () => media.removeEventListener('change', close);
  }, []);

  // Hide shortcuts while a phone keyboard is taking up the screen. Keep the
  // page's Save/Record action reachable, and avoid extra work while typing.
  useEffect(() => {
    const viewport = window.visualViewport;
    let fullHeight = viewport?.height ?? window.innerHeight;
    const update = () => {
      const height = viewport?.height ?? window.innerHeight;
      const target = document.activeElement;
      const editing = target instanceof HTMLElement && (target.matches('input:not([type="checkbox"]):not([type="radio"]), textarea') || target.isContentEditable);
      if (!editing) fullHeight = height;
      setKeyboardOpen(!!editing && fullHeight - height > 120);
    };
    viewport?.addEventListener('resize', update);
    window.addEventListener('resize', update);
    document.addEventListener('focusin', update);
    document.addEventListener('focusout', update);
    return () => {
      viewport?.removeEventListener('resize', update);
      window.removeEventListener('resize', update);
      document.removeEventListener('focusin', update);
      document.removeEventListener('focusout', update);
    };
  }, []);

  function openNavigation(trigger: HTMLButtonElement) {
    menuTrigger.current = trigger;
    navigationClose.current = false;
    setOpen(true);
  }
  function selected() { navigationClose.current = open; setOpen(false); window.scrollTo(0, 0); }

  function item(label: string, href: string, Icon: typeof Users, active: boolean, collapsed: boolean) {
    const link = <Link href={href} onClick={selected} aria-current={active ? 'page' : undefined}
      aria-label={collapsed ? label : undefined}
      className={cn('flex min-h-11 items-center gap-3 rounded-md px-3 py-2 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2', active ? 'bg-blue-50 text-blue-800 dark:bg-blue-950 dark:text-blue-100' : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground', collapsed && 'justify-center px-2')}>
      <span className="relative shrink-0"><Icon className="h-5 w-5" aria-hidden="true" />{collapsed && label === 'Students' && pendingNames > 0 && <span aria-hidden="true" className="absolute -right-1 -top-1 h-2 w-2 rounded-full bg-amber-500" />}</span>{!collapsed && <span className="flex min-w-0 flex-1 items-center justify-between gap-2"><span>{label}</span>{label === 'Students' && pendingNames > 0 && <span data-testid="sidebar-student-notifications" aria-label={`${pendingNames} pending name change requests`} className="rounded-full bg-amber-500 px-1.5 text-xs font-semibold text-white">{pendingNames > 9 ? '9+' : pendingNames}</span>}</span>}
    </Link>;
    return collapsed ? <Tooltip key={label}><TooltipTrigger asChild>{link}</TooltipTrigger><TooltipContent side="right">{label}</TooltipContent></Tooltip> : <div key={label}>{link}</div>;
  }

  function primaryNavigation(collapsed: boolean) {
    return <nav aria-label="Admin navigation" className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
      {primary.map(page => item(page.label, page.href, page.Icon, page.active, collapsed))}
      <button type="button" aria-label="More" aria-haspopup="dialog" aria-expanded={open} onClick={event => openNavigation(event.currentTarget)}
        className={cn('flex min-h-11 w-full items-center gap-3 rounded-md px-3 py-2 text-sm font-medium focus-visible:ring-2 focus-visible:ring-ring', moreActive ? 'bg-blue-50 text-blue-800 dark:bg-blue-950 dark:text-blue-100' : 'text-muted-foreground hover:bg-accent', collapsed && 'justify-center px-2')}>
        <MoreHorizontal className="h-5 w-5 shrink-0"/>{!collapsed && 'More'}
      </button>
    </nav>;
  }
  function moreNavigation() {
    const secondary = pages.filter(page => !['students', 'scores', 'finance'].includes(page.id) && (page.id !== 'overview' || user.role === 'admin'));
    return <nav aria-label="More options" className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
      {user.role === 'admin' && <>
        <p className="px-3 pt-2 text-xs font-semibold text-muted-foreground">All schools</p>
        {item('Recording progress', generalSchoolViewHref('progress'), ChartNoAxesColumnIncreasing, general && generalView === 'progress', false)}
        {item('School reports', generalSchoolViewHref('reports'), FileText, general && generalView === 'reports', false)}
        {item('General attendance', generalSchoolViewHref('attendance'), CalendarCheck, general && generalView === 'attendance', false)}
        {item('Users', '/users', Users, path === '/users', false)}
        <p className="px-3 pt-3 text-xs font-semibold text-muted-foreground">School management</p>
        {item('Choose a school', SCHOOL_SELECTION_PATH, Building2, path === SCHOOL_SELECTION_PATH && !requestedPage, false)}
      </>}
      {secondary.map(page => item(page.label, page.id === 'subjects' ? '/admin/subjects' : adminPageHref(schoolPath, page.id), icons[page.icon], activePage === page.id, false))}
    </nav>;
  }

  return <NavigationContext.Provider value={openNavigation}><Sheet open={open} onOpenChange={setOpen}>
    <div className="admin-portal flex min-h-screen min-w-0 bg-gray-50 dark:bg-gray-900 print:block">
      <a href="#admin-content" className="sr-only fixed left-4 top-4 z-[60] rounded-md bg-background p-3 focus:not-sr-only">Skip to page content</a>
      <aside data-testid="admin-sidebar" data-collapsed={preferences.collapsed} aria-label="Desktop navigation"
        className={cn('sticky top-0 hidden h-dvh shrink-0 flex-col border-r bg-background lg:flex print:hidden', preferences.collapsed ? 'w-16' : 'w-60')}>
        <div className={cn('flex min-h-16 items-center border-b px-3', preferences.collapsed ? 'justify-center px-2' : 'justify-between gap-2')}>
          {!preferences.collapsed && <span className="text-sm font-semibold">Seat of Wisdom</span>}
          <Button variant="ghost" size="icon" className="h-11 w-11 shrink-0"
            aria-label={preferences.collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-expanded={!preferences.collapsed}
            onClick={() => setPreferences(previous => ({ ...previous, collapsed: !previous.collapsed }))}>
            {preferences.collapsed ? <PanelLeftOpen className="h-5 w-5" /> : <PanelLeftClose className="h-5 w-5" />}
          </Button>
        </div>
        {!open && primaryNavigation(preferences.collapsed)}
      </aside>
      <div id="admin-content" ref={content} tabIndex={-1} className="admin-portal-content min-w-0 flex-1 pb-[calc(5rem+env(safe-area-inset-bottom,0px))] lg:pb-0 print:pb-0 outline-none">{children}</div>
    </div>
    <nav aria-label="Quick navigation" data-testid="mobile-navigation"
      className={cn('fixed inset-x-0 bottom-0 z-40 flex border-t border-slate-200 bg-background px-2 pt-1 shadow-[0_-2px_8px_rgba(0,0,0,0.06)] lg:hidden print:hidden', keyboardOpen && 'hidden')}
      style={{ paddingBottom: 'max(0.25rem, env(safe-area-inset-bottom, 0px))' }}>
      {primary.map(page => {
        const Icon = page.Icon;
        const active = page.active;
        return <Link key={page.id} href={page.href} onClick={selected}
          aria-current={active ? 'page' : undefined}
          className={cn('flex min-h-16 min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-lg border-t-4 px-1 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', active ? 'border-blue-700 bg-blue-50 text-blue-800 dark:bg-blue-950 dark:text-blue-100' : 'border-transparent text-muted-foreground hover:bg-accent')}>
          <span className="relative"><Icon className="h-5 w-5" aria-hidden="true" />{page.id === 'students' && pendingNames > 0 && <span className="absolute -right-3 -top-2 rounded-full bg-amber-600 px-1 text-[10px] text-white" aria-label={`${pendingNames} pending name change requests`}>{pendingNames > 9 ? '9+' : pendingNames}</span>}</span>
          <span>{page.label}</span>
        </Link>;
      })}
      <button type="button" aria-label="More" aria-haspopup="dialog" aria-expanded={open} onClick={event => openNavigation(event.currentTarget)}
        className={cn('flex min-h-16 min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-lg border-t-4 px-1 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', moreActive || open ? 'border-blue-700 bg-blue-50 text-blue-800 dark:bg-blue-950 dark:text-blue-100' : 'border-transparent text-muted-foreground hover:bg-accent')}>
        <MoreHorizontal className="h-5 w-5" aria-hidden="true" /><span>More</span>
      </button>
    </nav>
    <SheetContent side="left" className="flex w-[min(20rem,90vw)] max-w-full flex-col gap-0 p-0 [&>button]:inline-flex [&>button]:h-11 [&>button]:w-11 [&>button]:items-center [&>button]:justify-center"
      onCloseAutoFocus={event => {
        event.preventDefault();
        if (navigationClose.current) content.current?.focus();
        else menuTrigger.current?.focus();
        navigationClose.current = false;
      }}>
      <SheetHeader className="border-b px-6 py-5 pr-16 text-left"><SheetTitle>More</SheetTitle><SheetDescription>Reports, settings and other tools</SheetDescription></SheetHeader>
      {moreNavigation()}
    </SheetContent>
  </Sheet></NavigationContext.Provider>;
}
