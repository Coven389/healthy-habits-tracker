import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { PanelLeft } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { useIsMobile } from "@/hooks/use-mobile";

/**
 * Minimal sidebar implementation covering the exports App.tsx and
 * app-sidebar.tsx use (the original full shadcn sidebar was missing from
 * the repo). Desktop: fixed column. Mobile: slide-over toggled by
 * SidebarTrigger.
 */

interface SidebarContextValue {
  openMobile: boolean;
  setOpenMobile: (open: boolean) => void;
  toggle: () => void;
  isMobile: boolean;
}

const SidebarContext = React.createContext<SidebarContextValue | null>(null);

function useSidebar() {
  const ctx = React.useContext(SidebarContext);
  if (!ctx) throw new Error("useSidebar must be used within SidebarProvider");
  return ctx;
}

export function SidebarProvider({
  style,
  className,
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  const isMobile = useIsMobile();
  const [openMobile, setOpenMobile] = React.useState(false);
  const toggle = React.useCallback(() => {
    if (isMobile) setOpenMobile((open) => !open);
  }, [isMobile]);

  return (
    <SidebarContext.Provider
      value={{ openMobile, setOpenMobile, toggle, isMobile }}
    >
      <div
        style={style}
        className={cn("flex min-h-screen w-full", className)}
        {...props}
      >
        {children}
      </div>
    </SidebarContext.Provider>
  );
}

export function Sidebar({
  className,
  children,
  ...props
}: React.HTMLAttributes<HTMLElement>) {
  const { openMobile, setOpenMobile, isMobile } = useSidebar();
  const asideRef = React.useRef<HTMLElement>(null);
  const wasOpenRef = React.useRef(false);

  // Closed mobile sidebar is inert (not focusable / not in the a11y tree);
  // opening moves focus into it, Escape or closing returns focus to trigger.
  React.useEffect(() => {
    const aside = asideRef.current;
    if (aside) {
      (aside as HTMLElement & { inert?: boolean }).inert = isMobile && !openMobile;
    }
    if (isMobile && openMobile) {
      aside?.querySelector<HTMLElement>("a[href], button:not([disabled])")?.focus();
    } else if (isMobile && wasOpenRef.current && !openMobile) {
      document.getElementById("sidebar-trigger")?.focus();
    }
    wasOpenRef.current = openMobile;
  }, [isMobile, openMobile]);

  React.useEffect(() => {
    if (!openMobile) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpenMobile(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [openMobile, setOpenMobile]);

  return (
    <>
      {openMobile ? (
        <div
          aria-hidden="true"
          className="fixed inset-0 z-40 bg-black/50 md:hidden"
          onClick={() => setOpenMobile(false)}
        />
      ) : null}
      <aside
        ref={asideRef}
        id="app-sidebar"
        aria-label="Primary"
        aria-hidden={isMobile && !openMobile ? true : undefined}
        className={cn(
          "z-50 flex w-[var(--sidebar-width,14rem)] shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground",
          "max-md:fixed max-md:inset-y-0 max-md:left-0 max-md:transition-transform",
          openMobile ? "max-md:translate-x-0" : "max-md:-translate-x-full",
          className,
        )}
        {...props}
      >
        {children}
      </aside>
    </>
  );
}

export function SidebarTrigger({
  className,
  onClick,
  ...props
}: React.ComponentProps<typeof Button>) {
  const { toggle, openMobile } = useSidebar();
  return (
    <Button
      id="sidebar-trigger"
      variant="ghost"
      size="icon"
      aria-label={openMobile ? "Close navigation" : "Open navigation"}
      aria-expanded={openMobile}
      aria-controls="app-sidebar"
      className={cn("md:hidden", className)}
      onClick={(event) => {
        toggle();
        onClick?.(event);
      }}
      {...props}
    >
      <PanelLeft className="h-4 w-4" />
    </Button>
  );
}

export function SidebarHeader({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("flex flex-col gap-2 p-2", className)} {...props} />;
}

export function SidebarContent({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("flex min-h-0 flex-1 flex-col gap-2 overflow-auto", className)}
      {...props}
    />
  );
}

export function SidebarGroup({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("relative flex w-full min-w-0 flex-col p-2", className)} {...props} />;
}

export function SidebarGroupLabel({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "flex h-8 shrink-0 items-center rounded-md px-2 text-xs font-medium text-sidebar-foreground/70",
        className,
      )}
      {...props}
    />
  );
}

export function SidebarGroupContent({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("w-full text-sm", className)} {...props} />;
}

export function SidebarMenu({
  className,
  ...props
}: React.HTMLAttributes<HTMLUListElement>) {
  return <ul className={cn("flex w-full min-w-0 flex-col gap-1", className)} {...props} />;
}

export function SidebarMenuItem({
  className,
  ...props
}: React.LiHTMLAttributes<HTMLLIElement>) {
  return <li className={cn("relative", className)} {...props} />;
}

export interface SidebarMenuButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  asChild?: boolean;
  isActive?: boolean;
}

export const SidebarMenuButton = React.forwardRef<
  HTMLButtonElement,
  SidebarMenuButtonProps
>(({ asChild = false, isActive = false, className, onClick, ...props }, ref) => {
  const { setOpenMobile } = useSidebar();
  const Comp = asChild ? Slot : "button";
  return (
    <Comp
      ref={ref}
      data-active={isActive}
      className={cn(
        "flex w-full items-center gap-2 overflow-hidden rounded-md p-2 text-left text-sm outline-none transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring",
        isActive &&
          "bg-sidebar-accent font-medium text-sidebar-accent-foreground",
        className,
      )}
      onClick={(event: React.MouseEvent<HTMLButtonElement>) => {
        setOpenMobile(false);
        onClick?.(event);
      }}
      {...props}
    />
  );
});
SidebarMenuButton.displayName = "SidebarMenuButton";
