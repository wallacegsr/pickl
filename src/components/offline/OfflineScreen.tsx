"use client";

import { useEffect, useMemo, useSyncExternalStore } from "react";
import PicklMark from "@/components/brand/PicklMark";
import { formatPlanDateRange, useBrowserLocale } from "@/components/plan/PlanDate";
import ShoppingListPanel from "@/components/ShoppingListPanel";
import Toasts from "@/components/ui/Toasts";
import { apiFetch } from "@/lib/apiFetch";
import { requestedWeek, todayDateString } from "@/lib/dates";
import { planHref, weekName } from "@/lib/planLinks";
import { bestSavedList, readSavedLists, type SavedList } from "@/lib/savedShopping";
import type { ListOwner } from "@/lib/shoppingChanges";
import { loadedRange, requestedRange, type DateRange } from "@/lib/shoppingDates";
import { assumeUnreachable, openOutbox, outboxState, serverOutboxState, subscribeOutbox } from "@/lib/shoppingOutbox";

type Saved = NonNullable<ReturnType<typeof readSavedLists>>;

/** Read once: the list is saved again while it is on screen, which mustn't start it over. */
let savedOnce: Saved | null | undefined;
const readOnce = () => (savedOnce === undefined ? (savedOnce = readSavedLists()) : savedOnce);
const never = () => () => {};
const nothing = () => null;

const CHECK_MS = 5_000;
const RELOAD_KEY = "pickl-offline-reloaded-at";
/** If the page still can't be had once Pickl answers, don't go round and round. */
const RELOAD_AGAIN_MS = 30_000;

/**
 * What the service worker shows in place of any page it can't fetch, under
 * that page's own address: the shopping list, if that is what was asked for
 * and this device has a copy, or else that there is no connection.
 */
export default function OfflineScreen() {
  const place = useSyncExternalStore(never, () => window.location.pathname + window.location.search, nothing);
  const saved = useSyncExternalStore(never, readOnce, nothing);
  const today = useSyncExternalStore(never, todayDateString, nothing);
  const asked = useMemo(
    () => (place && saved && today ? shoppingListAt(place, saved, today) : null),
    [place, saved, today]
  );

  if (saved && asked && today) return <SavedShoppingList saved={saved} asked={asked} today={today} />;
  return <NoConnection saved={saved} today={today} wanted={place?.startsWith("/shopping") ?? false} />;
}

interface Asked {
  week: string;
  range: DateRange | null;
  owner: ListOwner;
  copy: SavedList;
}

/** The list an address asks for, as src/app/(app)/shopping/page.tsx reads it, if there is a copy. */
function shoppingListAt(place: string, saved: Saved, today: string): Asked | null {
  const url = new URL(place, "http://pickl");
  if (url.pathname !== "/shopping") return null;
  const q = url.searchParams;
  const owner: ListOwner =
    q.get("scope") === "private"
      ? { scope: "private", userId: q.get("userId") || saved.account }
      : { scope: "shared", userId: "" };
  const week = requestedWeek(q.get("week"), today);
  const range = requestedRange(q.get("from"), q.get("to"));
  const copy = bestSavedList(saved.lists, owner, range ?? loadedRange(week, today));
  return copy && { week, range, owner, copy };
}

/** The copies here, as links that open them. */
function SavedLinks({
  saved,
  today,
  except,
  className,
}: {
  saved: Saved;
  today: string;
  except?: SavedList;
  className?: string;
}) {
  const locale = useBrowserLocale() ?? "en";
  const others = saved.lists.filter((l) => l !== except);
  if (others.length === 0) return null;
  return (
    <ul className="pickl-offline-lists">
      {others.map((l) => {
        const whose =
          l.owner.scope === "shared" ? "Household" : l.owner.userId === saved.account ? "My Private Plan" : "Private plan";
        const showing = l.picked ? { range: l.range } : { week: l.range.from };
        return (
          <li key={`${l.owner.scope}|${l.owner.userId}|${l.range.from}|${l.range.to}`}>
            <a
              className={className}
              href={planHref("/shopping", { ...showing, today, scope: l.owner.scope, userId: l.owner.userId })}
            >
              {whose}: {l.picked ? formatPlanDateRange(l.range.from, l.range.to, locale) : weekName(l.range.from, today).toLowerCase()}
            </a>
          </li>
        );
      })}
    </ul>
  );
}

function SavedShoppingList({ saved, asked, today }: { saved: Saved; asked: Asked; today: string }) {
  const { week, range, owner, copy } = asked;
  const locale = useBrowserLocale() ?? "en";
  const { link } = useSyncExternalStore(subscribeOutbox, outboxState, serverOutboxState);

  useEffect(() => {
    // The page that was asked for couldn't be had; that much is known already.
    assumeUnreachable();
    openOutbox(saved.account);
  }, [saved.account]);

  return (
    <main className="pickl-offline-page">
      <div className="pickl-offline-bar">
        <span className="pickl-brand">
          <PicklMark size={22} />
          Pickl
        </span>
        {/* The list carries on where it is once it is live again; nobody's
            place in it should be lost to a page load they didn't ask for. */}
        {link === "ok" && (
          // Not a <Link>: a full load, out of this page and into the app.
          <a className="btn btn-sm btn-outline-secondary" href="/plan">
            Open the plan
          </a>
        )}
      </div>
      <div className="pickl-shop-page">
        <h2 className="mb-1">Shopping List</h2>
        <p className="pickl-shop-intro">
          {owner.scope === "shared" ? "Household" : owner.userId === saved.account ? "My Private Plan" : "Private plan"} ·{" "}
          {range ? formatPlanDateRange(range.from, range.to, locale) : weekName(week, today)}
        </p>
        <ShoppingListPanel
          week={week}
          range={range}
          today={today}
          scope={owner.scope}
          requestedUserId={owner.userId}
          units={copy.units ?? "original"}
          initialDays={copy.data.days}
          initialExtras={copy.data.extras}
          initialStaples={copy.data.staples}
          initialAisleCorrections={copy.data.aisleCorrections}
          savedCopy={copy}
          bare
        />
        {link === "unreachable" && saved.lists.length > 1 && (
          <section className="mt-4">
            <h6>Also on this device</h6>
            <SavedLinks saved={saved} today={today} except={copy} />
          </section>
        )}
      </div>
      <Toasts />
    </main>
  );
}

function NoConnection({ saved, today, wanted }: { saved: Saved | null; today: string | null; wanted: boolean }) {
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function check() {
      clearTimeout(timer);
      const res = await apiFetch("/api/health", { cache: "no-store", timeoutMs: 8_000 });
      const body = res.ok ? ((await res.json().catch(() => null)) as { app?: string } | null) : null;
      if (stopped) return;
      if (body?.app === "pickl" && mayReload()) {
        if (window.location.pathname === "/offline") window.location.replace("/plan");
        else window.location.reload();
        return;
      }
      timer = setTimeout(check, CHECK_MS);
    }
    const now = () => {
      if (document.visibilityState === "visible") void check();
    };
    now();
    window.addEventListener("online", now);
    document.addEventListener("visibilitychange", now);
    return () => {
      stopped = true;
      clearTimeout(timer);
      window.removeEventListener("online", now);
      document.removeEventListener("visibilitychange", now);
    };
  }, []);

  return (
    <main className="pickl-offline">
      <div>
        {/* The pickle is a hole, so it shows the page behind it. */}
        <div className="pickl-offline-mark">
          <PicklMark size={72} />
        </div>
        <h1>No connection</h1>
        <p>
          Pickl keeps your plan on your own server and can&rsquo;t reach it just now. This page will open by itself as
          soon as it can.
        </p>
        {saved && today ? (
          <>
            <p>
              {wanted
                ? "That shopping list isn’t on this device, but you can use:"
                : "Your shopping list is on this device, though:"}
            </p>
            <SavedLinks saved={saved} today={today} className="btn btn-primary" />
          </>
        ) : (
          <p className="small">Nothing has been lost. The plan is on the server, not in this browser.</p>
        )}
        <button type="button" className="btn btn-outline-secondary" onClick={() => window.location.reload()}>
          Try again
        </button>
      </div>
    </main>
  );
}

function mayReload(): boolean {
  try {
    if (Date.now() - Number(window.sessionStorage.getItem(RELOAD_KEY) ?? 0) < RELOAD_AGAIN_MS) return false;
    window.sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
    return true;
  } catch {
    // Nowhere to remember it, so leave it to the button.
    return false;
  }
}
