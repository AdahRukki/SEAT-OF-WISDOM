import { Component, Suspense, lazy, useEffect, useRef, type ErrorInfo, type ReactNode } from "react";
import { Switch, Route, Redirect, useLocation } from "wouter";
import { QueryClientProvider } from "@tanstack/react-query";
import { publicQueryClient } from "./lib/public-api";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { PageLoading } from "@/components/page-loading";
import NotFound from "@/pages/not-found";
import SchoolHomepage from "@/pages/school-homepage";

const PortalApp = lazy(() => import("./portal-app"));
const ResetPassword = lazy(() => import("@/pages/reset-password"));
const SchoolAbout = lazy(() => import("@/pages/school-about"));
const SchoolPrograms = lazy(() => import("@/pages/school-programs"));
const SchoolAdmissions = lazy(() => import("@/pages/school-admissions"));
const SchoolContact = lazy(() => import("@/pages/school-contact"));
const SchoolCareers = lazy(() => import("@/pages/school-careers"));
const NewsPage = lazy(() => import("@/pages/news"));
const NewsDetailPage = lazy(() => import("@/pages/news-detail"));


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
          <p className="text-gray-700">Please reload the page. If you submitted a payment or score, check whether it was saved before retrying.</p>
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
function PublicRoutes() {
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
      
      {/* Fallback */}
      <Route component={NotFound} />
    </Switch>
  );
}


const isPortalPath = (path: string) => path === '/portal' || path.startsWith('/portal/');

function App() {
  const [path] = useLocation();
  const inPortal = isPortalPath(path);
  const visitedPortal = useRef(inPortal);
  // When leaving the portal, reload the public shell so private module-level
  // caches/listeners cannot remain running in the public document.
  const leavingPortal = visitedPortal.current && !inPortal;
  useEffect(() => {
    if (inPortal) visitedPortal.current = true;
    if (leavingPortal) {
      if (localStorage.getItem('auth_token')) localStorage.setItem('portal_exit_timestamp', String(Date.now()));
      window.location.reload();
    }
  }, [inPortal, leavingPortal]);

  return <AppRenderBoundary><TooltipProvider><Suspense fallback={<PageLoading />}>
    {leavingPortal ? <PageLoading /> : inPortal ? <Switch>
      <Route path="/portal/portal"><Redirect to="/portal" replace /></Route>
      <Route path="/portal" nest><PortalApp /></Route>
    </Switch> : <QueryClientProvider client={publicQueryClient}>
      <Toaster />
      <PublicRoutes />
    </QueryClientProvider>}
  </Suspense></TooltipProvider></AppRenderBoundary>;
}

export default App;
