"use client";

import { Download } from "lucide-react";
import OverflowMenu from "@/components/ui/OverflowMenu";
import { usePlanContext } from "@/components/plan/PlanContext";
import PlanWeekTools from "@/components/plan/PlanWeekTools";

/**
 * "This week ▾" (or "Next week", …) in the Meal plan widget's header:
 * everything that acts on the whole week on screen, in one menu.
 *
 * These were four buttons in a footer under the grid (Copy last week, Saved
 * weeks, JSON, iCal), each as loud as the others and none of them what you
 * came to the plan for. They are all occasional, so they share one quiet
 * entry point beside the widget's title instead.
 *
 * The exports are links (they download), so they are plain menu items with an
 * href. Copy last week and Saved weeks hide themselves on a plan the viewer
 * can only look at; the exports never do.
 */
export default function PlanWeekMenu() {
  const { week, scope, requestedUserId } = usePlanContext();

  const params = new URLSearchParams({ week, scope });
  if (scope === "private") params.set("userId", requestedUserId);
  const qs = params.toString();

  return (
    <PlanWeekTools
      exportItems={
        <>
          <OverflowMenu.Header>Export</OverflowMenu.Header>
          <OverflowMenu.Item
            href={`/api/export/ical?${qs}`}
            target="_blank"
            title="An .ics calendar file you can import anywhere."
          >
            <Download size={16} aria-hidden="true" />
            Calendar file (.ics)
          </OverflowMenu.Item>
          <OverflowMenu.Item
            href={`/api/export/json?${qs}`}
            target="_blank"
            title="One entry per planned meal."
          >
            <Download size={16} aria-hidden="true" />
            JSON
          </OverflowMenu.Item>
        </>
      }
    />
  );
}
