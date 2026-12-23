import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import ServiceWorkerRegistrar from "@/components/ServiceWorkerRegistrar";
import {
  DEFAULT_PALETTE,
  PALETTE_HTML_ATTRIBUTE,
  PALETTE_STORAGE_KEY,
  PALETTE_VALUES,
} from "@/lib/paletteValues";
// Bootstrap recompiled from Sass with the Pickl "jar & brine" palette. Must
// NOT be swapped back to bootstrap/dist/css/bootstrap.min.css: the prebuilt
// file hardcodes the stock blue into every component. See the file's header.
import "@/styles/pickl-bootstrap.scss";
import "./globals.css";

export const metadata: Metadata = {
  // A page gives its own name and gets "Name · Pickl".
  title: { default: "Pickl", template: "%s · Pickl" },
  description: "Out of the pickle, onto the plate.",
  icons: {
    icon: "/icon.svg",
    // A real PNG, because iOS will not take the SVG above and falls back to a
    // screenshot of the page without one. Same pickle as the Android
    // launcher icon — see public/ and the drawables it was traced from.
    apple: "/apple-touch-icon.png",
  },
  appleWebApp: {
    // What "Add to Home Screen" produces on iOS: no browser chrome, and the
    // status bar drawn over the page rather than beside it. On iPhone this is
    // the only way to install Pickl at all.
    capable: true,
    title: "Pickl",
    statusBarStyle: "black-translucent",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // Lets the page reach under a notch and the home indicator; every fixed
  // element then pads itself back out with env(safe-area-inset-*).
  viewportFit: "cover",
  // Tints the browser and task-switcher chrome to match, per theme, so an
  // installed app does not sit in a white frame in dark mode.
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f6f8ef" },
    { media: "(prefers-color-scheme: dark)", color: "#141a14" },
  ],
};

// Runs before hydration to set data-bs-theme from localStorage (or OS
// preference on first visit), avoiding a flash of the wrong theme.
//
// The stored value is the user's *preference*: "light", "dark" or "system"
// (see src/lib/theme.ts). "system" — and anything unrecognised, including a
// first-ever visit — resolves against prefers-color-scheme here.
//
// This must stay localStorage-only and synchronous: it runs before React, and
// the logged-in user's saved preference isn't knowable this early. ThemeSync
// reconciles the two just after paint.
const themeInitScript = `
(function () {
  try {
    // NB: the storage key keeps its pre-"Pickl" name on purpose — renaming it
    // would silently discard every existing visitor's saved theme choice.
    // It must stay in sync with THEME_STORAGE_KEY in src/lib/theme.ts.
    var stored = localStorage.getItem("dinner-planner-theme");
    var prefersDark = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
    var theme = stored === "light" || stored === "dark"
      ? stored
      : (prefersDark ? "dark" : "light");
    document.documentElement.setAttribute("data-bs-theme", theme);
  } catch (e) {}
})();
`;

// Same trick, same reason: stamps the sidebar's collapsed/expanded state on
// <html> before React runs so the rail never paints at the wrong width. The
// CSS in globals.css keys --pickl-sidebar-w off this attribute; the React
// state in src/components/nav/sidebarState.ts only mirrors it for
// aria-expanded and the toggle's chevron.
//
// The key must stay in sync with SIDEBAR_STORAGE_KEY in
// src/components/nav/sidebarState.ts. Default (nothing stored) is expanded.
const sidebarInitScript = `
(function () {
  try {
    var collapsed = localStorage.getItem("pickl-sidebar-collapsed-v1") === "1";
    document.documentElement.setAttribute(
      "data-pickl-sidebar",
      collapsed ? "collapsed" : "expanded"
    );
  } catch (e) {}
})();
`;

// Third of the same kind: the colour palette, which is a separate axis from
// light/dark above. Must run before first paint for the same reason — a page
// that paints deep green and then swaps to cream is worse than either.
//
// The names and keys are interpolated from src/lib/paletteValues.ts rather
// than written out again here, so adding a palette needs no edit to this file.
// Default (nothing stored) is the original jar-and-brine green.
const paletteInitScript = `
(function () {
  try {
    var allowed = ${JSON.stringify(PALETTE_VALUES)};
    var palette = localStorage.getItem(${JSON.stringify(PALETTE_STORAGE_KEY)});
    document.documentElement.setAttribute(
      ${JSON.stringify(PALETTE_HTML_ATTRIBUTE)},
      allowed.indexOf(palette) === -1 ? ${JSON.stringify(DEFAULT_PALETTE)} : palette
    );
  } catch (e) {}
})();
`;

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Without it the browser refuses the scripts below; see src/proxy.ts.
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  // suppressHydrationWarning on each: browsers hide a nonce once it's read.
  const inline = (script: string) => (
    <script nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: script }} />
  );
  return (
    <html
      lang="en"
      // Bootstrap's reboot turns on smooth scrolling for the whole page.
      // This asks Next.js to suspend it for a route change, so a new page
      // starts at the top at once instead of gliding there; anchors and
      // scrollIntoView within a page stay smooth.
      data-scroll-behavior="smooth"
      // The three inline scripts below stamp data-bs-theme,
      // data-pickl-sidebar and data-pickl-palette onto this element before
      // React hydrates, so the
      // server HTML necessarily lacks them. Without this, React treats that
      // as a hydration mismatch and re-renders the entire root client-side -
      // which discards the very attributes the scripts set, so the page falls
      // back to the light theme even though localStorage says dark.
      suppressHydrationWarning
    >
      <head>
        {inline(themeInitScript)}
        {inline(sidebarInitScript)}
        {inline(paletteInitScript)}
      </head>
      <body>
        <ServiceWorkerRegistrar />
        {children}
      </body>
    </html>
  );
}
