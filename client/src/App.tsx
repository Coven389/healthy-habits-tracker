import { lazy, Suspense, useEffect, useRef } from "react";
import { Switch, Route, Redirect, Link, useLocation } from "wouter";
import { Toaster } from "@/components/ui/toaster";
import { BrandLogo } from "@/components/brand-logo";
import { SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/app-sidebar";
import { useAuth } from "@/hooks/use-auth";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { LogOut, Loader2 } from "lucide-react";
import NotFound from "@/pages/not-found";
import HomePage from "@/pages/home-page";
const SignIn = lazy(() => import("@/pages/sign-in"));
const CreateAccount = lazy(() => import("@/pages/create-account"));
const Home = lazy(() => import("@/pages/home"));
const Schedule = lazy(() => import("@/pages/schedule"));
const Dashboard = lazy(() => import("@/pages/dashboard"));
const ProgressPage = lazy(() => import("@/pages/progress"));
const Articles = lazy(() => import("@/pages/articles"));
const ArticleReader = lazy(() =>
  import("@/pages/articles").then((m) => ({ default: m.ArticleReader })),
);
const Privacy = lazy(() => import("@/pages/privacy"));
const Terms = lazy(() => import("@/pages/terms"));


const ROUTE_TITLES: Array<[RegExp, string]> = [
  [/^\/$/, "Healthy Habits Tracker"],
  [/^\/sign-in$/, "Sign in · Healthy Habits Tracker"],
  [/^\/create-account$/, "Create account · Healthy Habits Tracker"],
  [/^\/privacy$/, "Privacy Policy · Healthy Habits Tracker"],
  [/^\/terms$/, "Terms of Service · Healthy Habits Tracker"],
  [/^\/habits$/, "Today's habits · Healthy Habits Tracker"],
  [/^\/schedule$/, "Schedule · Healthy Habits Tracker"],
  [/^\/progress$/, "Your progress · Healthy Habits Tracker"],
  [/^\/articles$/, "Wellness library · Healthy Habits Tracker"],
  [/^\/articles\//, "Article · Healthy Habits Tracker"],
  [/^\/dashboard$/, "Dashboard · Healthy Habits Tracker"],
];

/** Updates the document title and moves focus to main content after
 * client-side navigation (not on first load, to avoid stealing focus). */
function RouteAccessibility() {
  const [location] = useLocation();
  const firstRender = useRef(true);
  useEffect(() => {
    const title = ROUTE_TITLES.find(([pattern]) => pattern.test(location))?.[1]
      ?? "Page not found · Healthy Habits Tracker";
    document.title = title;
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    document.getElementById("main-content")?.focus({ preventScroll: true });
  }, [location]);
  return null;
}

function SkipLink() {
  return (
    <a
      href="#main-content"
      className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-md focus:bg-background focus:px-4 focus:py-3 focus:font-medium focus:text-foreground focus:shadow-lg focus:outline-none focus:ring-2 focus:ring-ring"
    >
      Skip to main content
    </a>
  );
}

function RouteFallback() {
  return (
    <div className="flex min-h-40 items-center justify-center" role="status" aria-label="Loading page">
      <Loader2 className="h-8 w-8 animate-spin text-primary" aria-hidden="true" />
    </div>
  );
}

/** Tracker pages (sidebar shell). Daily check-in lives at /habits now
 * that / is the public home page; other tracker routes are unchanged. */
function TrackerRouter() {
  return (
    <Switch>
      <Route path="/habits" component={Home} />
      <Route path="/schedule" component={Schedule} />
      <Route path="/progress" component={ProgressPage} />
      <Route path="/articles" component={Articles} />
      <Route path="/articles/:slug" component={ArticleReader} />
      <Route path="/dashboard" component={Dashboard} />
      <Route component={NotFound} />
    </Switch>
  );
}

function TrackerApp() {
  const { user, logout, isLoggingOut, account } = useAuth();

  const style = {
    "--sidebar-width": "14rem",
    "--sidebar-width-icon": "3rem",
  };

  const initials = [user?.firstName?.[0], user?.lastName?.[0]]
    .filter(Boolean)
    .join("")
    .toUpperCase() || "U";

  return (
    <SidebarProvider style={style as React.CSSProperties}>
      <div className="flex min-h-screen w-full">
        <AppSidebar />
        <div className="flex flex-col flex-1 min-w-0">
          <header className="flex items-center justify-between gap-2 px-3 py-2 border-b sticky top-0 z-40 bg-background/80 backdrop-blur-md">
            <div className="flex items-center gap-2"><SidebarTrigger data-testid="button-sidebar-toggle" /><BrandLogo className="h-8 w-8 md:hidden" /></div>
            <div className="flex items-center gap-2">
              {!account && (
                <>
                  <Button asChild variant="ghost" size="sm">
                    <Link href="/sign-in">Sign in</Link>
                  </Button>
                  <Button asChild variant="outline" size="sm" className="hidden min-[420px]:inline-flex">
                    <Link href="/create-account">Create account</Link>
                  </Button>
                </>
              )}
              <div className="flex items-center gap-2">
                <Avatar className="w-7 h-7">
                  <AvatarImage src={user?.profileImageUrl || undefined} alt="" />
                  <AvatarFallback className="text-[10px]">{initials}</AvatarFallback>
                </Avatar>
                <span className="text-sm font-medium hidden sm:inline" data-testid="text-user-name">
                  {user?.firstName || "User"}
                  {account ? (
                    <span className="text-muted-foreground font-normal">
                      {" "}
                      · {account.email}
                    </span>
                  ) : (
                    <span className="text-muted-foreground font-normal">
                      {" "}
                      · guest
                    </span>
                  )}
                </span>
              </div>
              <Button
                variant="ghost"
                size="icon"
                disabled={isLoggingOut}
                onClick={logout}
                aria-label={
                  account
                    ? "Sign out of account (habit history stays on this device)"
                    : "Sign out (forgets the local name; habit history stays on this device)"
                }
                data-testid="button-logout"
              >
                {isLoggingOut ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <LogOut className="w-4 h-4" />
                )}
              </Button>
            </div>
          </header>
          <main id="main-content" tabIndex={-1} className="flex-1 overflow-auto outline-none">
            <Suspense fallback={<RouteFallback />}><TrackerRouter /></Suspense>
          </main>
        </div>
      </div>
    </SidebarProvider>
  );
}

const TRACKER_PATHS = [
  "/habits",
  "/schedule",
  "/progress",
  "/articles",
  "/articles/:slug",
  "/dashboard",
];

function AppContent() {
  const { isLoading, isAuthenticated } = useAuth();

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen" role="status" aria-label="Loading Healthy Habits Tracker">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <Suspense fallback={<RouteFallback />}>
    <Switch>
      <Route path="/" component={HomePage} />
      <Route path="/sign-in" component={SignIn} />
      <Route path="/create-account" component={CreateAccount} />
      <Route path="/privacy" component={Privacy} />
      <Route path="/terms" component={Terms} />
      {TRACKER_PATHS.map((path) => (
        <Route key={path} path={path}>
          {isAuthenticated ? <TrackerApp /> : <Redirect to="/sign-in" />}
        </Route>
      ))}
      <Route component={NotFound} />
    </Switch>
    </Suspense>
  );
}

function App() {
  return (
    <>
      <SkipLink />
      <RouteAccessibility />
      <AppContent />
      <Toaster />
    </>
  );
}

export default App;
