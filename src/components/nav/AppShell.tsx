"use client";

import Link from "next/link";
import { Container } from "react-bootstrap";
import BottomNav from "./BottomNav";
import SidebarNav from "./SidebarNav";
import UserMenu from "./UserMenu";
import { useSidebarCollapsed } from "./sidebarState";
import { APP_VERSION } from "@/lib/version";
import { ChevronsLeftIcon, ChevronsRightIcon } from "./icons";
import PicklMark from "@/components/brand/PicklMark";

/**
 * The app chrome. At a desk it is one surface: a collapsible left sidebar with
 * the wordmark at the top, the primary destinations, and the account menu at
 * the foot. A top bar over it held only the wordmark and the avatar, a second
 * band of chrome saying nothing the sidebar couldn't, so it went.
 *
 * Layout is a flex row of [sidebar, main]. The sidebar is `position: sticky`
 * inside that row rather than `position: fixed`, so it occupies a real column
 * and main content simply flows beside it — no margin-left compensation to
 * keep in sync, and nothing that can overlap.
 *
 * On a phone the sidebar is gone and a slim top bar comes back for the
 * wordmark and the account menu, over the page rather than coloured as chrome.
 *
 * Below 768px (the same breakpoint at which the /plan dashboard stops being a
 * grid, DASHBOARD_STACK_BREAKPOINT) the column would leave too little room for
 * content, so the sidebar leaves the flow entirely and the same destinations
 * appear in a fixed bottom bar instead (BottomNav).
 *
 * That bar replaced an off-canvas drawer. The drawer cost two taps to reach
 * anywhere and hid the current location behind a hamburger; a bottom bar keeps
 * all four destinations and the active one permanently visible, within thumb
 * reach rather than in the top corner. It is also what the platform's own apps
 * do, so it needs no explaining.
 */
export default function AppShell({ children }: { children: React.ReactNode }) {
  const { collapsed, toggle } = useSidebarCollapsed();

  return (
    <div className="pickl-shell">
      {/* Phones only; at a desk the sidebar carries both of these. */}
      <header className="pickl-topbar">
        <div className="pickl-topbar-inner">
          <Link href="/plan" className="pickl-brand">
            {/* The mark takes currentColor, so the hole shows the page. */}
            <PicklMark size={22} />
            Pickl
          </Link>

          <div className="ms-auto d-flex align-items-center">
            <UserMenu placement="bar" />
          </div>
        </div>
      </header>

      <div className="pickl-shell-body">
        {/* Hidden below md, where the top bar and BottomNav take over. */}
        <nav className="pickl-sidebar" id="pickl-sidebar-nav" aria-label="Primary">
          <Link href="/plan" className="pickl-brand pickl-sidebar-brand" title="Pickl">
            <PicklMark size={22} />
            <span className="pickl-sidebar-label">Pickl</span>
          </Link>
          <SidebarNav />
          <div className="pickl-sidebar-foot">
            <UserMenu placement="sidebar" />
            <div className="pickl-sidebar-meta">
              {/* Which build is actually running. Hidden on the collapsed
                  rail, where there is no width for it — the CSS keys off the
                  same attribute the labels do. */}
              <span className="pickl-sidebar-version">v{APP_VERSION}</span>

              <button
                type="button"
                className="pickl-icon-btn pickl-sidebar-toggle"
                onClick={toggle}
                // aria-expanded describes the sidebar this button controls.
                aria-expanded={!collapsed}
                aria-controls="pickl-sidebar-nav"
                aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
                title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              >
                {collapsed ? (
                  <ChevronsRightIcon size={18} />
                ) : (
                  <ChevronsLeftIcon size={18} />
                )}
              </button>
            </div>
          </div>
        </nav>

        <main className="pickl-main">
          <Container fluid="lg" className="py-4 pb-5">
            {children}
          </Container>
        </main>
      </div>

      {/* Hidden above md, where the sidebar is doing this job. */}
      <BottomNav />
    </div>
  );
}
