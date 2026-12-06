import { Component, Suspense, lazy, type ErrorInfo, type ReactNode } from "react";
import { Switch, Route, Redirect } from "wouter";
import AdminSidebar from "@/components/admin-sidebar";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider, useAuth } from "@/hooks/use-auth";
import NotFound from "@/pages/not-found";
import SchoolHomepage from "@/pages/school-homepage";
import { useEffect } from "react";
import { usePwaUpdate } from "@/hooks/use-pwa-update";
import { RefreshCw } from "lucide-react";
import { OfflineBanner } from "@/components/offline-banner";
import { Skeleton } from "@/components/ui/skeleton";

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
const ResetPassword = lazy(() => import("@/pages/reset-password"));
const SchoolAbout = lazy(() => import("@/pages/school-about"));
const SchoolPrograms = lazy(() => import("@/pages/school-programs"));
const SchoolAdmissions = lazy(() => import("@/pages/school-admissions"));
const SchoolContact = lazy(() => import("@/pages/school-contact"));
const SchoolCareers = lazy(() => import("@/pages/school-careers"));
const NewsPage = lazy(() => import("@/pages/news"));
const NewsDetailPage = lazy(() => import("@/pages/news-detail"));

// Shared, text-free loading state. No extra assets, requests or dependencies.
function PageLoading({ dashboard = false }: { dashboard?: boolean }) {
  return (
    <main role="status" aria-live="polite" aria-label="Loading page" aria-busy="true"
      data-testid="page-loading"
      className={dashboard ? "min-h-[50vh] space-y-6 p-4 sm:p-6" : "flex min-h-[50vh] items-center justify-center"}>
      {dashboard ? (
        <div aria-hidden="true" className="mx-auto max-w-7xl space-y-6">
          <Skeleton className="h-8 w-48 max-w-full motion-reduce:animate-none" />
          <Skeleton className="h-4 w-64 max-w-full motion-reduce:animate-none" />
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[0, 1, 2, 3].map(i => <div key={i} className="space-y-3 rounded-lg border bg-card p-4">
              <Skeleton className="h-4 w-2/3 motion-reduce:animate-none" />
              <Skeleton className="h-7 w-1/2 motion-reduce:animate-none" />
            </div>)}
          </div>
          <div className="space-y-4 rounded-lg border bg-card p-4">
            <Skeleton className="h-7 w-40 motion-reduce:animate-none" />
            {[0, 1, 2, 3, 4].map(i => <Skeleton key={i} className="h-10 w-full motion-reduce:animate-none" />)}
          </div>
        </div>
      ) : (
        <div aria-hidden="true" className="flex items-center gap-2">
          {[0, 1, 2].map(i => <span key={i}
            className="h-2.5 w-2.5 rounded-full bg-blue-600 dark:bg-blue-400 animate-bounce motion-reduce:animate-none"
            style={{ animationDelay: `${i * 120}ms` }} />)}
        </div>
      )}
    </main>
  );
}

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


// Prevent a single portal rendering exception from blanking the entire application.
// The error reference helps administrators report reproducible failures.
class AppRenderBoundary extends Component<{ children: ReactNode }, { error: Error | null; reference: string }> {
  state = { error: null as Error | null, reference: "" };

  static getDerivedStateFromError(error: Error) {
    return { error, reference: "" };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    const reference = new Date().toISOString();
    console.error("[AppRenderBoundary] Portal rendering failed", { reference, error, componentStack: info.componentStack });
    this.setState({ reference });
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <main role="alert" className="min-h-screen bg-gray-50 p-6 flex items-center justify-center">
        <div className="w-full max-w-xl rounded-lg border bg-white p-6 shadow-sm space-y-4">
          <h1 className="text-xl font-semibold text-gray-900">This page encountered an error</h1>
          <p className="text-gray-700">Your last action may have been saved. Check the payment ledger before submitting it again.</p>
          <p className="text-sm text-gray-600 break-words">Error: {this.state.error.message}</p>
          {this.state.reference && <p className="text-xs text-gray-500">Reference: {this.state.reference}</p>}
          <div className="flex flex-wrap gap-3">
            <button type="button" className="rounded bg-blue-700 px-4 py-2 text-white" onClick={() => this.setState({ error: null, reference: "" })}>Try again</button>
            <button type="button" className="rounded border px-4 py-2" onClick={() => window.location.reload()}>Reload page</button>
          </div>
        </div>
      </main>
    );
  }
}

// Main App Routes Component
function AppRoutes() {
  return (
    <Switch>
      {/* Public School Website Routes */}
      <Route path="/" component={SchoolHomepage} />
      <Route path="/about" component={SchoolAbout} />
      <Route path="/programs" component={SchoolPrograms} />
      <Route path="/admissions" component={SchoolAdmissions} />
      <Route path="/contact" component={SchoolContact} />
      <Route path="/careers" component={SchoolCareers} />
      <Route path="/news/:id" component={NewsDetailPage} />
      <Route path="/news" component={NewsPage} />
      
      {/* Password Reset Route - Public access */}
      <Route path="/reset-password" component={ResetPassword} />
      
      {/* Portal Routes - All portal routes start with /portal */}
      {/* Repair links created by the former nested login navigation. */}
      <Route path="/portal/portal"><Redirect to="/portal" replace /></Route>
      <Route path="/portal" nest>
        <PortalRoutes />
      </Route>
      
      {/* Fallback */}
      <Route component={NotFound} />
    </Switch>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AppRenderBoundary><TooltipProvider>
        <AuthProvider>
          <Toaster />
          <OfflineBanner />
          <AppRenderBoundary><Suspense fallback={<PageLoading />}><AppRoutes /></Suspense></AppRenderBoundary>
          <UpdateBanner />
        </AuthProvider>
      </TooltipProvider></AppRenderBoundary>
    </QueryClientProvider>
  );
}

export default App;
