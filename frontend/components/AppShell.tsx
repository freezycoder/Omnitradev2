"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { FormEvent, useEffect, useRef, useState } from "react";

import {
  ADMIN_SESSION_EVENT,
  ApiCapabilities,
  clearStoredAdminPassword,
  fetchApiCapabilities,
  getStoredAdminPassword,
  READ_ONLY_API_CAPABILITIES,
  setStoredAdminPassword,
  verifyAdminPassword
} from "@/lib/api";
import { CommandPalette, CommandPaletteTrigger } from "./CommandPalette";
import { RouteTransition } from "./RouteTransition";

type NavigationItem = {
  href: string;
  label: string;
  code: string;
  index: string;
  match?: string[];
  adminOnly?: boolean;
};

const scannerRoutes = ["/overview", "/long-term", "/short-term", "/international"];
const etfRoutes = ["/etf", "/etf/compare"];

const rawNavGroups: { label: string; index: string; adminOnly?: boolean; items: NavigationItem[] }[] = [
  {
    label: "Research",
    index: "01",
    items: [
      { href: "/overview", label: "Scanner", code: "SCAN", index: "01", match: scannerRoutes },
      { href: "/ticker", label: "Ticker Analysis", code: "TICK", index: "02" },
      { href: "/etf", label: "ETFs", code: "ETF", index: "03", match: etfRoutes },
      { href: "/watchlist", label: "Watchlist", code: "LIST", index: "04" }
    ]
  },
  {
    label: "Portfolio",
    index: "02",
    items: [{ href: "/portfolio", label: "Portfolio", code: "BOOK", index: "05" }]
  },
  {
    label: "Validation",
    index: "03",
    adminOnly: true,
    items: [
      { href: "/performance", label: "Performance Lab", code: "LAB", index: "06", adminOnly: true },
      { href: "/long-term-performance", label: "Long-Term Performance", code: "LONG", index: "07", adminOnly: true },
      { href: "/calibration", label: "Calibration", code: "CAL", index: "08", adminOnly: true }
    ]
  }
];

function isActive(pathname: string, item: NavigationItem) {
  const routes = item.match ?? [item.href];
  return routes.some((route) => {
    if (pathname === route) return true;
    if (route === "/etf") return pathname.startsWith("/etf/");
    return pathname.startsWith(`${route}/`);
  });
}

function NavigationGroups({
  pathname,
  capabilities,
  onNavigate
}: {
  pathname: string;
  capabilities: ApiCapabilities;
  onNavigate?: () => void;
}) {
  const isAdmin = Boolean(capabilities.admin_access_enabled);
  const visibleGroups = rawNavGroups
    .filter((group) => !group.adminOnly || isAdmin)
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => !item.adminOnly || isAdmin)
    }))
    .filter((group) => group.items.length > 0);

  return (
    <div className="space-y-8">
      {visibleGroups.map((group) => (
        <div key={group.label}>
          <div className="mono mb-3 px-3 text-[10px] uppercase tracking-[0.24em] text-[var(--dim)]">
            {group.index} / {group.label}
          </div>
          <div className="space-y-0.5">
            {group.items.map((item) => {
              const active = isActive(pathname, item);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={onNavigate}
                  aria-current={active ? "page" : undefined}
                  className={`group flex min-h-11 items-center gap-3 border-l-2 px-3 transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] hover:translate-x-1 ${
                    active
                      ? "border-l-[var(--accent)] bg-[var(--surface-accent)] text-[var(--accent-strong)]"
                      : "border-l-transparent text-[var(--muted)] hover:border-l-[var(--line-strong)] hover:bg-[var(--surface-muted)] hover:text-[var(--text)]"
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`mono shrink-0 text-[10px] tracking-[0.08em] transition-colors duration-300 ${
                      active ? "text-[var(--accent)]" : "text-[var(--dim)] group-hover:text-[var(--accent)]"
                    }`}
                  >
                    {item.index}
                  </span>
                  <span className="font-display text-xl leading-none tracking-[0.05em] uppercase">{item.label}</span>
                </Link>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const mobileMenuButtonRef = useRef<HTMLButtonElement>(null);
  const mobileCloseButtonRef = useRef<HTMLButtonElement>(null);
  const [capabilities, setCapabilities] = useState<ApiCapabilities>(READ_ONLY_API_CAPABILITIES);
  const [showAdminModal, setShowAdminModal] = useState(false);
  const [adminPasswordInput, setAdminPasswordInput] = useState("");
  const [adminError, setAdminError] = useState<string | null>(null);
  const [adminSubmitting, setAdminSubmitting] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);

  const refreshCapabilities = () => {
    fetchApiCapabilities()
      .then((payload) => {
        setCapabilities(payload);
      })
      .catch(() => {
        setCapabilities(READ_ONLY_API_CAPABILITIES);
      });
  };

  useEffect(() => {
    refreshCapabilities();
    window.addEventListener(ADMIN_SESSION_EVENT, refreshCapabilities);
    return () => window.removeEventListener(ADMIN_SESSION_EVENT, refreshCapabilities);
  }, [pathname]);

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!mobileMenuOpen) {
      return;
    }
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    mobileCloseButtonRef.current?.focus();

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setMobileMenuOpen(false);
        mobileMenuButtonRef.current?.focus();
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [mobileMenuOpen]);

  function closeMobileMenu() {
    setMobileMenuOpen(false);
  }

  async function handleAdminLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!adminPasswordInput.trim()) {
      setAdminError("Please enter password.");
      return;
    }
    setAdminSubmitting(true);
    setAdminError(null);
    try {
      await verifyAdminPassword(adminPasswordInput);
      setStoredAdminPassword(adminPasswordInput);
      setAdminPasswordInput("");
      setShowAdminModal(false);
      refreshCapabilities();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Authentication failed.";
      if (msg.includes("401") || msg.toLowerCase().includes("incorrect")) {
        setAdminError("Incorrect password.");
      } else {
        setAdminError(msg);
      }
    } finally {
      setAdminSubmitting(false);
    }
  }

  function handleAdminLogout() {
    clearStoredAdminPassword();
    refreshCapabilities();
  }

  const currentItem = rawNavGroups
    .flatMap((group) => group.items)
    .find((item) => isActive(pathname, item));
  const onLanding = pathname === "/";
  const moduleCode = currentItem?.code ?? (onLanding ? "HOME" : "NAV");
  const moduleLabel = currentItem?.label ?? (onLanding ? "Landing" : "Navigation");

  const isAdmin = Boolean(capabilities.admin_access_enabled);
  const hasStoredPassword = Boolean(getStoredAdminPassword());

  return (
    <div className="terminal-grid min-h-screen">
      <div className="mx-auto flex min-h-screen w-full max-w-[1600px]">
        <aside className="hidden w-[248px] shrink-0 flex-col border-r border-[var(--line-soft)] bg-[var(--background)] py-6 lg:flex">
          <Link href="/overview" aria-label="OmniTrade overview" className="mb-10 block px-5">
            <Image
              src="/brand/omnitrade-sidebar-logo.png"
              alt="OmniTrade Research"
              width={900}
              height={272}
              priority
              className="h-auto w-[172px] transition-opacity duration-300 hover:opacity-80"
            />
            <div className="gold-drift mono mt-2 text-[10px] tracking-[0.22em]">TERMINAL // OPS</div>
          </Link>

          <div className="mb-6 px-5">
            <CommandPaletteTrigger onClick={() => setCommandPaletteOpen(true)} />
          </div>

          <nav aria-label="Primary navigation" className="flex-1 px-2">
            <NavigationGroups pathname={pathname} capabilities={capabilities} />
          </nav>

          <div className="mt-8 flex flex-col gap-3 border-t border-[var(--line-soft)] px-5 pt-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span aria-hidden="true" className="pulse-dot h-1.5 w-1.5 bg-[var(--green)] text-[var(--green)]" />
                <span className="mono text-[10px] uppercase tracking-[0.14em] text-[var(--dim)]">Market live // NYS</span>
              </div>
            </div>
            <div className="flex items-center justify-between pt-1">
              <span className="mono text-[10px] uppercase tracking-[0.14em] text-[var(--dim)]">
                Admin: <span className={isAdmin ? "text-[var(--accent-strong)]" : "text-[var(--dim)]"}>{isAdmin ? "Active" : "Locked"}</span>
              </span>
              {isAdmin ? (
                hasStoredPassword ? (
                  <button
                    type="button"
                    onClick={handleAdminLogout}
                    className="mono text-[10px] text-[var(--muted)] underline hover:text-[var(--text)]"
                  >
                    Lock
                  </button>
                ) : null
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setShowAdminModal(true);
                    setAdminError(null);
                  }}
                  className="mono text-[10px] text-[var(--accent)] underline hover:text-[var(--accent-strong)]"
                >
                  Unlock
                </button>
              )}
            </div>
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 border-b border-[var(--line-strong)] bg-[color-mix(in_srgb,var(--background)_92%,transparent)] px-4 py-3 backdrop-blur-md lg:hidden">
            <div className="flex min-h-11 items-center justify-between gap-2">
              <Link href="/overview" aria-label="OmniTrade overview" className="min-w-0 shrink">
                <Image
                  src="/brand/omnitrade-sidebar-logo.png"
                  alt="OmniTrade Research"
                  width={900}
                  height={272}
                  priority
                  className="h-auto w-24 sm:w-32"
                />
              </Link>
              <div className="flex min-w-0 items-center gap-2">
                <CommandPaletteTrigger compact onClick={() => setCommandPaletteOpen(true)} />
                <button
                  ref={mobileMenuButtonRef}
                  type="button"
                  aria-expanded={mobileMenuOpen}
                  aria-controls="mobile-navigation"
                  aria-label="Open navigation"
                  onClick={() => setMobileMenuOpen(true)}
                  className="button min-w-11 shrink-0 gap-2"
                >
                  <svg aria-hidden="true" viewBox="0 0 20 20" className="h-4 w-4 fill-none stroke-current" strokeWidth="1.75">
                    <path d="M3 5h14M3 10h14M3 15h14" />
                  </svg>
                  Menu
                </button>
              </div>
            </div>
          </header>
          <main id="main-content" tabIndex={-1} className="min-w-0 flex-1 px-4 py-5 sm:px-6 lg:px-8 lg:py-7">
            <RouteTransition>{children}</RouteTransition>
          </main>

          <footer className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 border-t border-[var(--line-soft)] bg-[var(--surface)] px-4 py-2.5 sm:px-6 lg:px-8">
            <div className="flex flex-wrap gap-x-6 gap-y-1">
              <span className="mono text-[10px] uppercase tracking-[0.14em] text-[var(--dim)]">
                Module <span className="text-[var(--accent-strong)]">{moduleCode}</span>
              </span>
              <span className="mono flex items-center gap-1.5 text-[10px] uppercase tracking-[0.14em] text-[var(--dim)]">
                Stream <span aria-hidden="true" className="pulse-dot h-1 w-1 bg-[var(--green)] text-[var(--green)]" />{" "}
                <span className="text-[var(--green)]">Connected</span>
              </span>
            </div>
            <span className="mono text-[10px] uppercase tracking-[0.14em] text-[var(--dim)]">OmniTrade Research Terminal</span>
          </footer>
        </div>
      </div>

      {mobileMenuOpen ? (
        <div className="app-overlay lg:hidden">
          <button
            type="button"
            aria-label="Dismiss navigation"
            className="absolute inset-0 bg-black/70"
            onClick={closeMobileMenu}
          />
          <div
            id="mobile-navigation"
            role="dialog"
            aria-modal="true"
            aria-label="Navigation"
            className="mobile-drawer relative z-10 flex h-full w-[min(20rem,calc(100vw-3rem))] flex-col border-r border-[var(--line-strong)] bg-[var(--background)] shadow-2xl"
          >
            <div className="flex items-center justify-between gap-3 border-b border-[var(--line-soft)] px-4 py-4">
              <Link href="/overview" aria-label="OmniTrade overview" onClick={closeMobileMenu} className="min-w-0">
                <Image
                  src="/brand/omnitrade-sidebar-logo.png"
                  alt="OmniTrade Research"
                  width={900}
                  height={272}
                  className="h-auto w-32"
                />
              </Link>
              <button
                ref={mobileCloseButtonRef}
                type="button"
                aria-label="Close"
                onClick={closeMobileMenu}
                className="button min-w-11 shrink-0"
              >
                Close
              </button>
            </div>
            <nav aria-label="Mobile navigation" className="min-h-0 flex-1 overflow-y-auto px-2 py-5">
              <NavigationGroups pathname={pathname} capabilities={capabilities} onNavigate={closeMobileMenu} />
            </nav>
            <div className="flex items-center justify-between gap-3 border-t border-[var(--line-soft)] px-5 py-4">
              <span className="mono text-[10px] uppercase tracking-[0.14em] text-[var(--dim)]">
                Admin: <span className={isAdmin ? "text-[var(--accent-strong)]" : "text-[var(--dim)]"}>{isAdmin ? "Active" : "Locked"}</span>
              </span>
              {isAdmin ? (
                hasStoredPassword ? (
                  <button
                    type="button"
                    onClick={handleAdminLogout}
                    className="mono text-[10px] text-[var(--muted)] underline hover:text-[var(--text)]"
                  >
                    Lock
                  </button>
                ) : null
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setShowAdminModal(true);
                    setAdminError(null);
                  }}
                  className="mono text-[10px] text-[var(--accent)] underline hover:text-[var(--accent-strong)]"
                >
                  Unlock
                </button>
              )}
            </div>
          </div>
        </div>
      ) : null}

      <CommandPalette open={commandPaletteOpen} isAdmin={isAdmin} onOpenChange={setCommandPaletteOpen} />

      {showAdminModal ? (
        <div className="app-overlay admin-modal-overlay flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs">
          <div className="w-full max-w-sm border border-[var(--line-strong)] bg-[var(--surface)] p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-[var(--line-soft)] pb-3">
              <span className="font-display text-lg tracking-wide uppercase text-white">Unlock Admin Area</span>
              <button
                type="button"
                onClick={() => setShowAdminModal(false)}
                className="text-xs text-[var(--dim)] hover:text-white"
              >
                ✕
              </button>
            </div>
            <p className="mt-3 text-xs leading-5 text-[var(--muted)]">
              Enter the administrator password to view Performance Lab, Long-Term Performance, and Calibration.
            </p>
            <form onSubmit={handleAdminLogin} className="mt-4 space-y-3">
              <input
                type="password"
                placeholder="Password..."
                value={adminPasswordInput}
                onChange={(e) => setAdminPasswordInput(e.target.value)}
                className="field w-full"
                autoFocus
                disabled={adminSubmitting}
              />
              {adminError ? <div role="alert" className="text-xs text-[var(--red)]">{adminError}</div> : null}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAdminModal(false)}
                  className="button text-xs"
                  disabled={adminSubmitting}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="button text-xs font-semibold text-white"
                  disabled={adminSubmitting}
                >
                  {adminSubmitting ? "Verifying..." : "Unlock"}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
