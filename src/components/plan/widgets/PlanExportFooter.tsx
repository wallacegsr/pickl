"use client";

import { Button } from "react-bootstrap";
import { usePlanContext } from "@/components/plan/PlanContext";
import PlanWeekTools from "@/components/plan/PlanWeekTools";

/**
 * Export actions for the meal plan, pinned to the bottom of the Meal plan
 * widget.
 *
 * These used to sit in the page chrome above the board. They belong to the
 * plan itself — they export whatever week and scope the grid is showing — so
 * they live with it. Rendered as a Card.Footer *outside* the widget's
 * scrolling body, so they stay put rather than scrolling away with a long
 * week.
 *
 * "Copy last week" and "Saved weeks" sit here too, on the left: like the
 * exports they act on the whole week on screen. They hide themselves on a
 * plan the viewer can only look at.
 */
export default function PlanExportFooter() {
  const { week, scope, requestedUserId } = usePlanContext();

  const params = new URLSearchParams({ week, scope });
  if (scope === "private") params.set("userId", requestedUserId);
  const qs = params.toString();

  return (
    <div className="d-flex flex-wrap gap-2 align-items-center">
      <PlanWeekTools />
      <span className="text-body-secondary small me-1 ms-sm-auto">Export this week:</span>
      <Button
        size="sm"
        variant="outline-secondary"
        href={`/api/export/json?${qs}`}
        target="_blank"
        title="Download this week's plan as JSON, one entry per planned meal."
      >
        JSON
      </Button>
      <Button
        size="sm"
        variant="outline-secondary"
        href={`/api/export/ical?${qs}`}
        target="_blank"
        title="Download this week's plan as an .ics calendar file you can import anywhere."
      >
        iCal
      </Button>
    </div>
  );
}
