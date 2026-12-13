import { Switch, Route, Redirect, Link } from "wouter";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/app-sidebar";
import { useAuth } from "@/hooks/use-auth";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { LogOut, Loader2 } from "lucide-react";
import NotFound from "@/pages/not-found";
import HomePage from "@/pages/home-page";
import SignIn from "@/pages/sign-in";
import CreateAccount from "@/pages/create-account";
import Home from "@/pages/home";
import Schedule from "@/pages/schedule";
import Dashboard from "@/pages/dashboard";
import ProgressPage from "@/pages/progress";
import Articles, { ArticleReader } from "@/pages/articles";
import Privacy from "@/pages/privacy";
import Terms from "@/pages/terms";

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
            <SidebarTrigger data-testid="button-sidebar-toggle" />
            <div className="flex items-center gap-2">
              {!account && (
                <>
                  <Button asChild variant="ghost" size="sm">
                    <Link href="/sign-in">Sign in</Link>
                  </Button>
                  <Button asChild variant="outline" size="sm">
                    <Link href="/create-account">Create account</Link>
                  </Button>
                </>
              )}
              <div className="flex items-center gap-2">
                <Avatar className="w-7 h-7">
                  <AvatarImage src={user?.profileImageUrl || undefined} alt={user?.firstName || "User"} />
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
          <main className="flex-1 overflow-auto">
            <TrackerRouter />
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
      <div className="flex items-center justify-center min-h-screen">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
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
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <AppContent />
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
