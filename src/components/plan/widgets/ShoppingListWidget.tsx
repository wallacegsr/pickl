"use client";

import ShoppingListPanel from "@/components/ShoppingListPanel";
import { usePlanContext } from "../PlanContext";

/**
 * The ingredient checklist for today, the next 7 days or the week, with the
 * same switches as the Shopping page (remembered per device, shared between
 * the two). Staples and aisle corrections arrive with the panel's own fetch;
 * the staples themselves are managed on the Shopping page, which has the room.
 *
 * `shoppingListDays` is handed straight through from the server component by
 * reference — see the note on PlanContextValue.shoppingListDays. That prop
 * identity is the mechanism that keeps this list in step with a shake
 * without a page reload, so it must not be copied or memoized on the way
 * here.
 */
export default function ShoppingListWidget() {
  const { week, today, scope, requestedUserId, units, shoppingListDays } = usePlanContext();
  return (
    <ShoppingListPanel
      bare
      week={week}
      today={today}
      scope={scope}
      requestedUserId={requestedUserId}
      units={units}
      initialDays={shoppingListDays}
    />
  );
}
