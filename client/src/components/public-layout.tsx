import type { ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { useAuth } from "@/hooks/use-auth";
import { BrandLogo } from "@/components/brand-logo";
import { Button } from "@/components/ui/button";

/**
 * Header/footer shell for the public pages (home, sign-in,
 * create-account). Tracker pages keep the sidebar shell in App.tsx.
 */
export function PublicLayout({ children }: { children: ReactNode }) {
  const { account, isAuthenticated, logout } = useAuth();
  const [location, setLocation] = useLocation();
  const isGuest = isAuthenticated && !account;

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-40 border-b bg-background/80 backdrop-blur-md">
        <div className="mx-auto flex w-full max-w-5xl items-center justify-between gap-2 px-4 py-3">
          <Link href="/">
            <span
              className="flex cursor-pointer items-center gap-2"
              data-testid="link-home-logo"
            >
              <BrandLogo className="h-9 w-9" />
              <span className="hidden text-base font-bold min-[420px]:inline sm:text-lg">
                Healthy Habits Tracker
              </span>
            </span>
          </Link>
          <nav className="flex items-center gap-1 sm:gap-2">
            {account ? (
              <>
                <Button asChild size="sm">
                  <Link href="/habits">Open tracker</Link>
                </Button>
                <Button asChild variant="ghost" size="sm">
                  <Link href="/dashboard">Dashboard</Link>
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    void logout().then(() => setLocation("/"));
                  }}
                  data-testid="button-header-sign-out"
                >
                  Sign out
                </Button>
              </>
            ) : (
              <>
                {isGuest && (
                  <Button asChild size="sm">
                    <Link href="/habits">Open tracker</Link>
                  </Button>
                )}
                {location !== "/sign-in" && (
                  <Button asChild variant="ghost" size="sm">
                    <Link href="/sign-in">Sign in</Link>
                  </Button>
                )}
                {location !== "/create-account" && (
                  <Button
                    asChild
                    variant={isGuest ? "outline" : "default"}
                    size="sm"
                  >
                    <Link href="/create-account">Create account</Link>
                  </Button>
                )}
              </>
            )}
          </nav>
        </div>
      </header>
      <main id="main-content" tabIndex={-1} className="flex-1 outline-none">{children}</main>
      <footer className="border-t">
        <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-2 px-4 py-4 text-sm text-muted-foreground">
          <span>Healthy Habits Tracker — seven small habits, one day at a time.</span>
          <span className="flex gap-4">
            <Link href="/" className="inline-block py-2 underline">
              Home
            </Link>
            <Link href="/sign-in" className="inline-block py-2 underline">
              Sign in
            </Link>
            <Link href="/create-account" className="inline-block py-2 underline">
              Create account
            </Link>
            <Link href="/privacy" className="inline-block py-2 underline">
              Privacy
            </Link>
            <Link href="/terms" className="inline-block py-2 underline">
              Terms
            </Link>
          </span>
        </div>
      </footer>
    </div>
  );
}
