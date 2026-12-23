"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Scope } from "@/db/schema";
import type { RecipeOption } from "@/lib/planRecipes";
import { apiFetch, errorFrom } from "@/lib/apiFetch";

/** Old enough that someone may have added a recipe or a star since. */
const STALE_AFTER_MS = 2 * 60_000;

interface PickerRecipes {
  /** null until the first answer for this calendar. */
  recipes: RecipeOption[] | null;
  /** Why there are none, when the request failed and nothing older is held. */
  error: string | null;
  /**
   * Asks for them if there is nothing yet, or what is here is getting old.
   * Cheap to call often: the plan calls it as a pointer arrives over the
   * grid, so by the time a slot is opened the list is usually there.
   */
  load: () => void;
}

/**
 * Every recipe one calendar's slots can hold, fetched when first wanted and
 * kept while the page is open. What is held stays on screen while a newer
 * copy is on its way.
 */
export function usePickerRecipes(scope: Scope, requestedUserId: string): PickerRecipes {
  const key = `${scope}|${scope === "private" ? requestedUserId : ""}`;
  const [held, setHeld] = useState<{ key: string; recipes: RecipeOption[] } | null>(null);
  const [failed, setFailed] = useState<{ key: string; error: string } | null>(null);
  const loadedAt = useRef<{ key: string; at: number } | null>(null);
  const inFlight = useRef<string | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const load = useCallback(() => {
    const last = loadedAt.current;
    if (inFlight.current === key) return;
    if (last?.key === key && Date.now() - last.at < STALE_AFTER_MS) return;
    inFlight.current = key;
    setFailed(null);
    void (async () => {
      const params = new URLSearchParams({ scope });
      if (scope === "private") params.set("userId", requestedUserId);
      const res = await apiFetch(`/api/plan/recipes?${params}`);
      const data = res.ok
        ? ((await res.json().catch(() => null)) as { recipes?: RecipeOption[] } | null)
        : null;
      const error = data?.recipes ? null : await errorFrom(res, "Couldn't load your recipes.");
      if (inFlight.current === key) inFlight.current = null;
      if (!mounted.current) return;
      if (data?.recipes) {
        loadedAt.current = { key, at: Date.now() };
        setHeld({ key, recipes: data.recipes });
      } else {
        setFailed({ key, error: error! });
      }
    })();
  }, [key, scope, requestedUserId]);

  const recipes = held?.key === key ? held.recipes : null;
  return { recipes, error: recipes === null && failed?.key === key ? failed.error : null, load };
}
