"use client";

import Link from "next/link";
import { Col, Row } from "react-bootstrap";
import { Stars } from "@/components/recipes/CookRatingSheet";
import PlanDate, { DATE_WITH_YEAR } from "@/components/plan/PlanDate";
import type { RatingRecipeRow, RatingsReport as Report } from "@/lib/reports";
import {
  StackedBody,
  StackedCell,
  StackedEmpty,
  StackedHead,
  StackedHeader,
  StackedRow,
  StackedTable,
} from "./StackedTable";

/**
 * The Ratings tab of Past Preserves: four short answers from the cook log.
 * Rendering only — what counts as "best", and who may see what, is decided
 * in src/lib/reports.ts (getRatingsReport).
 *
 * Every average is shown beside how many ratings it came from. A 5.0 from one
 * person and a 4.6 from eight are different claims, and a ranked list that
 * hid the counts would present the first as the better recipe.
 */

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function Average({ row }: { row: RatingRecipeRow }) {
  if (row.average === null) return <span className="text-body-secondary">Not rated</span>;
  return (
    <span className="d-inline-flex align-items-center gap-1 flex-wrap">
      <Stars value={row.average} />
      <span className="small text-body-secondary">
        {row.average.toFixed(1)} · {plural(row.ratings, "rating")}
      </span>
    </span>
  );
}

function RecipeLink({ id, name }: { id: string; name: string }) {
  return (
    <Link href={`/recipes/${id}`} className="link-body-emphasis">
      {name}
    </Link>
  );
}

function RankedTable({
  rows,
  empty,
  showCooks,
}: {
  rows: RatingRecipeRow[];
  empty: string;
  showCooks?: boolean;
}) {
  return (
    <StackedTable>
      <StackedHead>
        <StackedRow>
          <StackedHeader>Recipe</StackedHeader>
          {showCooks && <StackedHeader>Times cooked</StackedHeader>}
          <StackedHeader>Rating</StackedHeader>
        </StackedRow>
      </StackedHead>
      <StackedBody>
        {rows.map((r) => (
          <StackedRow key={r.recipeId}>
            <StackedCell label="Recipe">
              <RecipeLink id={r.recipeId} name={r.recipeName} />
            </StackedCell>
            {showCooks && <StackedCell label="Times cooked">{r.cooks}</StackedCell>}
            <StackedCell label="Rating">
              <Average row={r} />
            </StackedCell>
          </StackedRow>
        ))}
        {rows.length === 0 && <StackedEmpty colSpan={showCooks ? 3 : 2}>{empty}</StackedEmpty>}
      </StackedBody>
    </StackedTable>
  );
}

export default function RatingsReport({ report }: { report: Report }) {
  if (report.totalCooks === 0) {
    return (
      <p className="text-body-secondary">
        Nothing recorded as cooked in this range yet. Rate a meal from the
        plan, the recipe page or the dashboard&apos;s &ldquo;How was it?&rdquo;
        and it will show up here.
      </p>
    );
  }

  return (
    <div>
      <p className="text-body-secondary small">
        {plural(report.totalCooks, "meal")} recorded as cooked,{" "}
        {plural(report.totalRatings, "rating")}
        {report.spanStart && report.spanEnd ? (
          <>
            , from <PlanDate date={report.spanStart} options={DATE_WITH_YEAR} /> to{" "}
            <PlanDate date={report.spanEnd} options={DATE_WITH_YEAR} />
          </>
        ) : (
          ""
        )}
        .
      </p>

      <Row className="g-3">
        <Col md={6}>
          <h3 className="h6">Best rated</h3>
          <p className="text-body-secondary small mb-2">
            {report.bestIsFallback
              ? "Nothing has averaged 4 stars from at least two ratings yet, so here is everything rated so far."
              : "Averaging 4 stars or more, from at least two ratings."}
          </p>
          <RankedTable rows={report.best} empty="Nothing rated in this range." />
        </Col>

        <Col md={6}>
          <h3 className="h6">Least liked</h3>
          <p className="text-body-secondary small mb-2">
            Averaging under 3 stars, from at least two ratings. The shake
            already picks these less often.
          </p>
          <RankedTable rows={report.least} empty="Nothing has been a repeat disappointment." />
        </Col>

        <Col md={6}>
          <h3 className="h6">Most cooked</h3>
          <p className="text-body-secondary small mb-2">
            Times recorded as made, rated or not — which can differ from how
            often it was planned.
          </p>
          <RankedTable rows={report.mostCooked} empty="Nothing cooked in this range." showCooks />
        </Col>

        <Col md={6}>
          <h3 className="h6">Recent notes</h3>
          {report.recentNotes.length === 0 ? (
            <p className="text-body-secondary small">No notes in this range.</p>
          ) : (
            <ul className="list-unstyled mb-0">
              {report.recentNotes.map((n) => (
                <li key={n.id} className="border-bottom py-2">
                  <div className="d-flex flex-wrap align-items-center gap-2 small">
                    <RecipeLink id={n.recipeId} name={n.recipeName} />
                    {n.rating !== null && <Stars value={n.rating} label={`${n.rating} out of 5`} />}
                    <span className="text-body-secondary">
                      {n.userName}, <PlanDate date={n.date} options={DATE_WITH_YEAR} />
                    </span>
                  </div>
                  <div className="mt-1" style={{ whiteSpace: "pre-wrap" }}>
                    {n.note}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Col>
      </Row>
    </div>
  );
}
