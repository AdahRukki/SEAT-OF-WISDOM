import { Suspense, lazy, useEffect } from "react";
import { Switch, Route, Redirect } from "wouter";
import AdminSidebar from "@/components/admin-sidebar";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { AuthProvider, useAuth } from "@/hooks/use-auth";
import NotFound from "@/pages/not-found";
import { usePwaUpdate } from "@/hooks/use-pwa-update";
import { RefreshCw } from "lucide-react";
import { OfflineBanner } from "@/components/offline-banner";
import { PageLoading } from "@/components/page-loading";

const SubjectManagementDashboard = lazy(() => import("@/components/subject-management-dashboard"));
const Login = lazy(() => import("@/pages/login"));
const AdminDashboard = lazy(() => import("@/pages/admin-dashboard"));
const GeneralSchool = lazy(() => import("@/pages/general-school"));
const SchoolSelection = lazy(() => import("@/pages/general-school").then(module => ({default:module.SchoolSelection})));
const AdminSchool = lazy(() => import("@/pages/admin-school"));
const StudentDashboard = lazy(() => import("@/pages/student-dashboard"));
const TeacherDashboard = lazy(() => import("@/pages/teacher-dashboard"));
const UserManagement = lazy(() => import("@/pages/user-management"));
const Profile = lazy(() => import("@/pages/profile"));

// Portal Routes Component for authenticated users
function PortalRoutes() {
  const { user, isLoading, isAuthenticated } = useAuth();

  // Enhanced security for portal routes with session monitoring
  useEffect(() => {
    // Prevent back navigation for logged out users accessing portal
    if (!isLoading && !isAuthenticated) {
      const preventBackNavigation = (event: PopStateEvent) => {
        if (window.location.pathname.startsWith('/portal') && window.location.pathname !== '/portal/login') {
          event.preventDefault();
          window.location.href = '/portal/login';
        }
      };
      
      window.addEventListener('popstate', preventBackNavigation);
      
      return () => {
        window.removeEventListener('popstate', preventBackNavigation);
      };
    }

    // Monitor navigation away from portal - auto-logout for security
    if (isAuthenticated) {
      const handleNavigationAway = () => {
        // If user navigates away from /portal paths, trigger logout
        if (!window.location.pathname.startsWith('/portal')) {
          // Store flag to logout when they come back
          localStorage.setItem('portal_exit_timestamp', Date.now().toString());
        }
      };

      const handleFocus = () => {
        // Check if user came back to portal after navigating away
        const exitTimestamp = localStorage.getItem('portal_exit_timestamp');
        if (exitTimestamp && window.location.pathname.startsWith('/portal')) {
          const timeDiff = Date.now() - parseInt(exitTimestamp);
          // If more than 5 minutes passed, logout
          if (timeDiff > 300000) {
            localStorage.removeItem('portal_exit_timestamp');
            window.location.href = '/portal/login?session_expired=1';
          }
        }
      };

      window.addEventListener('beforeunload', handleNavigationAway);
      window.addEventListener('focus', handleFocus);
      
      return () => {
        window.removeEventListener('beforeunload', handleNavigationAway);
        window.removeEventListener('focus', handleFocus);
      };
    }
  }, [isAuthenticated, isLoading]);

  if (isLoading) {
    return <PageLoading />;
  }

  if (!isAuthenticated) {
    return (
      <Switch>
        <Route path="/login" component={Login} />
        <Route path="/" component={Login} />
        <Route component={Login} />
      </Switch>
    );
  }

  return (
    <AdminSidebar><Suspense fallback={<PageLoading dashboard />}><Switch>
      <Route path="/login" component={Login} />
      {(user?.role === 'admin' || user?.role === 'sub-admin') ? (
        <>
          <Route path="/">{user?.role === 'admin' ? <GeneralSchool /> : <AdminDashboard />}</Route>
          <Route path="/admin">{user?.role === 'admin' ? <GeneralSchool /> : <AdminDashboard />}</Route>
          <Route path="/admin/subjects">{user?.role === "admin" ? <main className="p-4 sm:p-6"><SubjectManagementDashboard /></main> : <p role="alert">Main administrator access required.</p>}</Route>
          <Route path="/admin/general"><GeneralSchool /></Route>
          <Route path="/admin/schools" component={SchoolSelection} />
          <Route path="/admin/school/:schoolId" component={AdminSchool} />
          <Route path="/users" component={UserManagement} />
          <Route path="/profile" component={Profile} />
        </>
      ) : user?.role === 'teacher' ? (
        <>
          <Route path="/" component={TeacherDashboard} />
          <Route path="/scores" component={TeacherDashboard} />
          <Route path="/teacher"><Redirect to="/portal/scores" replace /></Route>
          <Route path="/profile" component={Profile} />
        </>
      ) : (
        <>
          <Route path="/" component={StudentDashboard} />
          <Route path="/student" component={StudentDashboard} />
          <Route path="/profile" component={Profile} />
        </>
      )}
      <Route component={NotFound} />
    </Switch></Suspense></AdminSidebar>
  );
}

// Lightweight banner shown when a new app version is ready to install
function UpdateBanner() {
  const { updateReady, applyUpdate } = usePwaUpdate();

  if (!updateReady) return null;

  return (
    <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 flex items-center gap-3 rounded-lg bg-blue-600 px-4 py-3 text-white shadow-lg text-sm max-w-xs w-full">
      <RefreshCw className="h-4 w-4 shrink-0" />
      <span className="flex-1">New version available</span>
      <button
        onClick={applyUpdate}
        className="font-semibold underline underline-offset-2 hover:no-underline whitespace-nowrap"
      >
        Update now
      </button>
    </div>
  );
}



export default function PortalApp() {
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    // Only a portal visit installs the offline shell; public browsing does not.
    let disposed = false;
    let cleanup: (() => void) | undefined;
    navigator.serviceWorker.register('/service-worker.js').then(registration => {
      if (disposed) return;
      const notify = () => window.dispatchEvent(new Event('sw-update-ready'));
      const updateFound = () => {
        const worker = registration.installing;
        if (worker) worker.addEventListener('statechange', () => {
          if (!disposed && worker.state === 'installed' && navigator.serviceWorker.controller) notify();
        });
      };
      let lastCheck = 0;
      const checkUpdate = () => {
        if (!navigator.onLine || Date.now() - lastCheck < 60000) return;
        lastCheck = Date.now();
        void registration.update().catch(() => {});
      };
      registration.addEventListener('updatefound', updateFound);
      window.addEventListener('online', checkUpdate);
      window.addEventListener('focus', checkUpdate);
      if (registration.waiting && navigator.serviceWorker.controller) notify();
      updateFound();
      cleanup = () => {
        registration.removeEventListener('updatefound', updateFound);
        window.removeEventListener('online', checkUpdate);
        window.removeEventListener('focus', checkUpdate);
      };
    }).catch(error => console.warn('Service worker registration failed:', error));
    return () => { disposed = true; cleanup?.(); };
  }, []);

  return <QueryClientProvider client={queryClient}>
    <AuthProvider>
      <Toaster />
      <OfflineBanner />
      <Suspense fallback={<PageLoading />}><PortalRoutes /></Suspense>
      <UpdateBanner />
    </AuthProvider>
  </QueryClientProvider>;
}
