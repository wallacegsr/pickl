import type { Metadata } from "next";
import OfflineScreen from "@/components/offline/OfflineScreen";

export const metadata: Metadata = { title: "Offline" };

/**
 * Where a navigation lands when the network is gone.
 *
 * Deliberately outside the (app) route group, so it needs no session and no
 * database: the service worker keeps this page, and what it keeps must be the
 * same for everyone and say nothing about anyone (see public/sw.js). The
 * shopping list it can show is this device's own copy, which the page reads
 * for itself once it is open (src/lib/savedShopping.ts).
 */
export default function OfflinePage() {
  return <OfflineScreen />;
}
