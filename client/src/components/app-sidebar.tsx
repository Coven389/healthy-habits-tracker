import { useLocation, Link } from "wouter";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarHeader,
} from "@/components/ui/sidebar";
import { CheckSquare, Clock, BarChart3, TrendingUp, BookOpen, Home } from "lucide-react";
import { SyncStatus } from "@/components/sync-status";
import { BrandLogo } from "@/components/brand-logo";

const navItems = [
  { title: "Home", url: "/", icon: Home },
  { title: "Habits", url: "/habits", icon: CheckSquare },
  { title: "Schedule", url: "/schedule", icon: Clock },
  { title: "Progress", url: "/progress", icon: TrendingUp },
  { title: "Articles", url: "/articles", icon: BookOpen },
  { title: "Dashboard", url: "/dashboard", icon: BarChart3 },
];

export function AppSidebar() {
  const [location] = useLocation();

  return (
    <Sidebar>
      <SidebarHeader className="p-4">
        <Link href="/">
          <div className="flex items-center gap-2 cursor-pointer" data-testid="link-logo">
            <BrandLogo className="h-8 w-8" />
            <span className="font-bold text-sm">Healthy Habits</span>
          </div>
        </Link>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>Navigation</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {navItems.map((item) => {
                const isActive = location === item.url || (item.url === "/articles" && location.startsWith("/articles/"));
                return (
                  <SidebarMenuItem key={item.title}>
                    <SidebarMenuButton
                      asChild
                      isActive={isActive}
                      data-testid={`nav-${item.title.toLowerCase()}`}
                    >
                      <Link href={item.url} aria-current={isActive ? "page" : undefined}>
                        <item.icon className="w-4 h-4" />
                        <span>{item.title}</span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <div className="p-2">
        <SyncStatus />
      </div>
    </Sidebar>
  );
}
