import { useEffect, useRef, useState } from "react";
import { NavLink, Navigate, Route, Routes, Link, useNavigate, useLocation } from "react-router-dom";
import { LayoutDashboard, Package, Home, Tags, Settings, LogOut, Store, Menu, X, Info, ShoppingBag, Users, Boxes, User } from "lucide-react";
import { isAuthenticated, logout, getCmsSession, isAdminOrAbove } from "./store/auth";
import { ProfileModal } from "./components/ProfileModal";
import { QueryClientProvider } from "@tanstack/react-query";
import { queryClient } from "./lib/queries";
import { CmsProvider } from "./store/cmsStore";
import { useCms } from "./store/cmsContext";
import { ToastProvider } from "./components/ui";
import { useToast } from "./store/toastContext";
import { useMediaQuery } from "../hooks/useMediaQuery";
import { cn } from "./lib/utils";
import { useCmsScrollRestoration } from "./lib/scrollRestoration";
import LoginPage from "./pages/LoginPage";
import DashboardPage from "./pages/DashboardPage";
import AccountsPage from "./pages/AccountsPage";
import ProductsPage from "./pages/ProductsPage";
import ProductFormPage from "./pages/ProductFormPage";
import SoldPage from "./pages/SoldPage";
import SalesHistoryPage from "./pages/SalesHistoryPage";
import InventoryPage from "./pages/InventoryPage";
import HomepagePage from "./pages/HomepagePage";
import TypesPage from "./pages/TypesPage";
import SettingsPage from "./pages/SettingsPage";
import AboutPage from "./pages/AboutPage";
import LegalEditorPage from "./pages/LegalEditorPage";
import "../styles/cms-theme.css";

const NAV_SECTIONS = [
  {
    label: "Main",
    items: [
      { label: "Dashboard", to: "/cms-admin", icon: LayoutDashboard, end: true, staffAllowed: true },
      { label: "Sell", to: "/cms-admin/sell", icon: ShoppingBag, end: false, staffAllowed: true },
      { label: "Products", to: "/cms-admin/products", icon: Package, end: false, staffAllowed: true },
      { label: "Inventory", to: "/cms-admin/inventory", icon: Boxes, end: false, staffAllowed: false },
      { label: "Categories", to: "/cms-admin/categories", icon: Tags, end: false, staffAllowed: false },
    ],
  },
  {
    label: "Content",
    items: [
      { label: "Homepage", to: "/cms-admin/homepage", icon: Home, end: false, staffAllowed: false },
      { label: "About", to: "/cms-admin/about", icon: Info, end: false, staffAllowed: false },
    ],
  },
];

function RequireAdmin({ children }: { children: React.ReactNode }) {
  const role = getCmsSession()?.user?.role;
  if (!isAdminOrAbove(role)) {
    return <Navigate to="/cms-admin" replace />;
  }
  return <>{children}</>;
}

const SETTINGS_ITEM = { label: "Settings", to: "/cms-admin/settings", icon: Settings, end: false };
const ACCOUNTS_ITEM = { label: "Accounts", to: "/cms-admin/accounts", icon: Users, end: false };

const NAV_TITLES: Record<string, string> = {
  "/cms-admin": "Dashboard",
  "/cms-admin/sell": "Sell",
  "/cms-admin/sales-history": "Sales History",
  "/cms-admin/products": "Products",
  "/cms-admin/inventory": "Inventory",
  "/cms-admin/products/new": "Add Product",
  "/cms-admin/homepage": "Homepage",
  "/cms-admin/about": "About Page",
  "/cms-admin/categories": "Categories",
  "/cms-admin/settings": "Settings",
  "/cms-admin/accounts": "Accounts",
};

function SidebarSectionTitle({ label, collapsed, divider = true }: { label: string; collapsed: boolean; divider?: boolean }) {
  return (
    <div aria-hidden={collapsed} className="relative flex h-5 shrink-0 items-center px-2.5">
      {divider && (
        <div
          className={cn(
            "absolute left-1/2 top-1/2 h-px w-8 -translate-x-1/2 -translate-y-1/2 bg-[var(--border-base)] transition-opacity duration-200",
            collapsed ? "opacity-100" : "pointer-events-none opacity-0"
          )}
        />
      )}
      <span
        className={cn(
          "relative overflow-hidden whitespace-nowrap text-[11px] font-medium uppercase tracking-wide transition-all duration-200",
          collapsed ? "max-w-0 opacity-0" : "max-w-[120px] opacity-100",
          collapsed ? "text-transparent" : "text-[var(--fg-muted)]"
        )}
      >
        {label}
      </span>
    </div>
  );
}

function SidebarNavItem({ item, collapsed }: { item: { label: string; to: string; icon: typeof LayoutDashboard; end: boolean }; collapsed: boolean }) {
  return (
    <NavLink
      to={item.to}
      end={item.end}
      className={({ isActive }) =>
        cn(
          "group flex items-center gap-2.5 rounded-md px-2.5 py-2.5 text-[13px] transition-colors md:py-1.5",
          isActive
            ? "bg-[var(--bg-subtle)] text-[var(--fg-base)] shadow-[var(--borders-base)]"
            : "text-[var(--fg-subtle)] hover:bg-[var(--bg-subtle-hover)] hover:text-[var(--fg-base)]"
        )
      }
    >
      <span className="flex h-4 w-4 shrink-0 items-center justify-center">
        <item.icon className="h-4 w-4" />
      </span>
      <span
        className={cn(
          "overflow-hidden whitespace-nowrap transition-all duration-200",
          collapsed ? "w-0 opacity-0" : "w-auto opacity-100"
        )}
      >
        {item.label}
      </span>
    </NavLink>
  );
}

function SidebarFooterLink({ to, icon: Icon, label, collapsed }: { to: string; icon: typeof Store; label: string; collapsed: boolean }) {
  return (
    <Link
      to={to}
      className="flex items-center gap-2.5 rounded-md px-2.5 py-2.5 text-[13px] text-[var(--fg-subtle)] transition-colors hover:bg-[var(--bg-subtle-hover)] hover:text-[var(--fg-base)] md:py-1.5"
    >
      <span className="flex h-4 w-4 shrink-0 items-center justify-center">
        <Icon className="h-4 w-4" />
      </span>
      <span
        className={cn(
          "overflow-hidden whitespace-nowrap transition-all duration-200",
          collapsed ? "w-0 opacity-0" : "w-auto opacity-100"
        )}
      >
        {label}
      </span>
    </Link>
  );
}

function OfflineNotice() {
  const { showToast } = useToast();

  useEffect(() => {
    if (!navigator.onLine) showToast("No internet connection.");

    const handleOffline = () => showToast("No internet connection.");
    const handleOnline = () => showToast("Connection restored.");

    const interval = setInterval(() => {
      if (!navigator.onLine) showToast("No internet connection.");
    }, 10_000);

    window.addEventListener("offline", handleOffline);
    window.addEventListener("online", handleOnline);
    return () => {
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("online", handleOnline);
      clearInterval(interval);
    };
  }, [showToast]);

  return null;
}

const ROUTE_DIRTY_KEY_MAP: Record<string, string> = {
  "/cms-admin/homepage": "orange-cms-homepage",
  "/cms-admin/about": "orange-cms-about",
  "/cms-admin/settings": "orange-cms-settings",
};

function UnsavedChangesNotice() {
  const { configDirty } = useCms();
  const { showToast, dismissWarnings } = useToast();
  const location = useLocation();
  const prevDirtyRef = useRef<Set<string>>(new Set());
  const prevPathRef = useRef(location.pathname);

  useEffect(() => {
    const pathChanged = prevPathRef.current !== location.pathname;
    prevPathRef.current = location.pathname;

    const activeKey = ROUTE_DIRTY_KEY_MAP[location.pathname];

    if (pathChanged) {
      dismissWarnings();
      if (activeKey && configDirty.includes(activeKey)) {
        requestAnimationFrame(() => showToast("Unsaved changes. Click Save to apply them.", true, "warning"));
      }
    } else if (activeKey) {
      const added = configDirty.filter((key) => !prevDirtyRef.current.has(key));
      if (added.includes(activeKey)) {
        showToast("Unsaved changes. Click Save to apply them.", true, "warning");
      } else if (prevDirtyRef.current.has(activeKey) && !configDirty.includes(activeKey)) {
        dismissWarnings();
      }
    }

    prevDirtyRef.current = new Set(configDirty);
  }, [configDirty, location.pathname, showToast, dismissWarnings]);

  return null;
}

function AdminShell({ onLogout }: { onLogout: () => void }) {
  const navigate = useNavigate();
  const location = useLocation();
  const isDesktop = useMediaQuery("(min-width: 768px)");
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [, setProfileTick] = useState(0);
  const mainRef = useRef<HTMLElement>(null);
  useCmsScrollRestoration(mainRef);
  const me = getCmsSession()?.user ?? null;
  const canAccessAdmin = isAdminOrAbove(me?.role);
  const { settings } = useCms();
  const navCollapsed = isDesktop ? collapsed : false;

  const handleLogout = () => {
    logout();
    onLogout();
    navigate("/cms-admin", { replace: true });
  };

  const currentTitle = NAV_TITLES[location.pathname] ?? "Products";

  useEffect(() => {
    document.title = `${currentTitle} · ${settings.storeName || "Store"} CMS`;
  }, [currentTitle, settings.storeName]);

  useEffect(() => {
    setMobileNavOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (isDesktop) setMobileNavOpen(false);
  }, [isDesktop]);

  useEffect(() => {
    if (!mobileNavOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileNavOpen(false);
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", handleKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleKey);
    };
  }, [mobileNavOpen]);

  return (
    <ToastProvider>
      <OfflineNotice />
      <UnsavedChangesNotice />
    <div className="cms-admin flex h-[100dvh] overflow-hidden bg-[var(--bg-subtle)] text-[var(--fg-base)]">
      <div
        className={cn(
          "fixed inset-0 z-[60] bg-[var(--bg-overlay)] transition-opacity duration-200 md:hidden",
          mobileNavOpen ? "opacity-100" : "pointer-events-none opacity-0"
        )}
        onClick={() => setMobileNavOpen(false)}
        aria-hidden
      />
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-[70] flex w-72 max-w-[85vw] flex-col border-r border-[var(--border-base)] bg-[var(--bg-base)] transition-all duration-200 md:static md:z-auto md:max-w-none md:shrink-0 md:translate-x-0",
          mobileNavOpen ? "translate-x-0" : "-translate-x-full",
          collapsed ? "md:w-16" : "md:w-56"
        )}
      >
        <div className="flex h-14 items-center gap-2 border-b border-[var(--border-base)] px-3">
          <div
            className={cn(
              "flex items-center gap-2 overflow-hidden transition-all duration-200",
              navCollapsed ? "w-0 opacity-0" : "mr-auto w-auto opacity-100"
            )}
          >
            {settings.faviconUrl?.trim() ? (
              <img
                src={settings.faviconUrl}
                alt=""
                className="h-7 w-7 shrink-0 object-contain"
              />
            ) : (
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[var(--button-inverted)]">
                <span className="text-sm font-bold text-[var(--contrast-fg-primary)]">O</span>
              </div>
            )}
            <div className="flex flex-col whitespace-nowrap">
              <span className="text-[13px] font-medium text-[var(--fg-base)]">
                {settings.storeName || "Store"}
              </span>
              <span className="text-[11px] text-[var(--fg-muted)]">CMS Admin</span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMobileNavOpen(false)}
            className="ml-auto flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-[var(--fg-subtle)] hover:bg-[var(--bg-subtle-hover)] hover:text-[var(--fg-base)] md:hidden"
            aria-label="Close menu"
          >
            <X className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={() => setCollapsed(!collapsed)}
            className={cn(
              "hidden h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--fg-subtle)] hover:bg-[var(--bg-subtle-hover)] hover:text-[var(--fg-base)] md:flex",
              navCollapsed ? "mx-auto" : "ml-auto mr-1.5"
            )}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            <Menu className="h-4 w-4" />
          </button>
        </div>

        <nav className="flex flex-1 flex-col gap-3 overflow-y-auto p-3">
          {NAV_SECTIONS.map((section) => {
            const visibleItems = section.items.filter(
              (item) => canAccessAdmin || item.staffAllowed
            );
            if (visibleItems.length === 0) return null;
            return (
              <div key={section.label} className="flex flex-col gap-0.5">
                <SidebarSectionTitle label={section.label} collapsed={navCollapsed} divider={section.label !== "Main"} />
                {visibleItems.map((item) => (
                  <SidebarNavItem key={item.to} item={item} collapsed={navCollapsed} />
                ))}
              </div>
            );
          })}
          {canAccessAdmin ? (
            <div className="mt-auto flex flex-col gap-0.5">
              <SidebarSectionTitle label="Settings" collapsed={navCollapsed} />
              <SidebarNavItem item={SETTINGS_ITEM} collapsed={navCollapsed} />
              <SidebarNavItem item={ACCOUNTS_ITEM} collapsed={navCollapsed} />
            </div>
          ) : (
            <div className="mt-auto flex flex-col gap-0.5">
              <SidebarSectionTitle label="Account" collapsed={navCollapsed} />
              <button
                type="button"
                onClick={() => setProfileOpen(true)}
                className="flex items-center gap-2.5 rounded-md px-2.5 py-2.5 text-left text-[13px] text-[var(--fg-subtle)] transition-colors hover:bg-[var(--bg-subtle-hover)] hover:text-[var(--fg-base)] md:py-1.5"
              >
                <span className="flex h-4 w-4 shrink-0 items-center justify-center">
                  <User className="h-4 w-4" />
                </span>
                <span
                  className={cn(
                    "overflow-hidden whitespace-nowrap transition-all duration-200",
                    navCollapsed ? "w-0 opacity-0" : "w-auto opacity-100"
                  )}
                >
                  My Account
                </span>
              </button>
            </div>
          )}
        </nav>

        <div className="flex flex-col gap-0.5 border-t border-[var(--border-base)] p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:pb-3">
          <SidebarFooterLink to="/" icon={Store} label="Storefront" collapsed={navCollapsed} />
          <button
            type="button"
            onClick={handleLogout}
            className="flex items-center gap-2.5 rounded-md px-2.5 py-2.5 text-left text-[13px] text-[var(--fg-subtle)] transition-colors hover:bg-[var(--bg-subtle-hover)] hover:text-[var(--fg-base)] md:py-1.5"
          >
            <span className="flex h-4 w-4 shrink-0 items-center justify-center">
              <LogOut className="h-4 w-4" />
            </span>
            <span
              className={cn(
                "overflow-hidden whitespace-nowrap transition-all duration-200",
                navCollapsed ? "w-0 opacity-0" : "w-auto opacity-100"
              )}
            >
              Logout
            </span>
          </button>
        </div>
      </aside>

      <div className="flex flex-1 flex-col overflow-hidden transition-all duration-200">
        <div className="flex h-14 shrink-0 items-center gap-2 border-b border-[var(--border-base)] bg-[var(--bg-base)] px-3 sm:px-4">
          <button
            type="button"
            onClick={() => setMobileNavOpen(true)}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-[var(--fg-subtle)] transition-colors hover:bg-[var(--bg-subtle-hover)] hover:text-[var(--fg-base)] md:hidden"
            aria-label="Open menu"
            aria-expanded={mobileNavOpen}
          >
            <Menu className="h-5 w-5" />
          </button>
          <nav className="flex min-w-0 items-center gap-1 text-[13px]">
            <span className="hidden text-[var(--fg-muted)] sm:inline">{settings.storeName || "Store"}</span>
            <span className="hidden text-[var(--fg-muted)] sm:inline">/</span>
            <span className="truncate font-medium text-[var(--fg-base)]">{currentTitle}</span>
          </nav>
          {me && (
            <span className="ml-auto hidden max-w-[40%] truncate text-[13px] text-[var(--fg-muted)] sm:block">
              {me.name}
            </span>
          )}
        </div>

        <main ref={mainRef} className="flex-1 overflow-y-auto p-3 sm:p-4">
          <Routes>
            <Route index element={<DashboardPage />} />
            <Route path="sell" element={<SoldPage />} />
            <Route path="sales-history" element={<SalesHistoryPage />} />
            <Route path="products" element={<ProductsPage />} />
            <Route path="products/new" element={<RequireAdmin><ProductFormPage /></RequireAdmin>} />
            <Route path="products/:productId/edit" element={<RequireAdmin><ProductFormPage /></RequireAdmin>} />
            <Route path="inventory" element={<RequireAdmin><InventoryPage /></RequireAdmin>} />
            <Route path="homepage" element={<RequireAdmin><HomepagePage /></RequireAdmin>} />
            <Route path="about" element={<RequireAdmin><AboutPage /></RequireAdmin>} />
            <Route path="categories" element={<RequireAdmin><TypesPage /></RequireAdmin>} />
            <Route path="settings" element={<RequireAdmin><SettingsPage /></RequireAdmin>} />
            <Route path="legal/:slug/edit" element={<RequireAdmin><LegalEditorPage /></RequireAdmin>} />
            <Route path="accounts" element={<RequireAdmin><AccountsPage /></RequireAdmin>} />
          </Routes>
        </main>
      </div>
    </div>
    <ProfileModal
      open={profileOpen}
      onClose={() => setProfileOpen(false)}
      onSaved={() => setProfileTick((n) => n + 1)}
    />
    </ToastProvider>
  );
}
export default function AdminApp() {
  const [authed, setAuthed] = useState(isAuthenticated());

  if (!authed) {
    return <LoginPage onSuccess={() => setAuthed(true)} />;
  }
  return (
    <QueryClientProvider client={queryClient}>
      <CmsProvider>
        <AdminShell onLogout={() => setAuthed(false)} />
      </CmsProvider>
    </QueryClientProvider>
  );
}
