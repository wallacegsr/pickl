"use client";

import { useState, type ReactNode } from "react";
import { Alert, Button } from "react-bootstrap";
import RecipeBulkConfirm, { type BulkRequest } from "@/components/recipes/RecipeBulkConfirm";

/**
 * "Copy to…" on a single recipe: a button on the edit page, an item in the
 * recipe page's "⋯" menu (RecipeActions).
 *
 * Not a separate copy path: it opens the same confirmation the recipe list
 * uses, with a selection of one, so a single copy and a bulk copy are checked
 * and described by exactly the same server code.
 *
 * useRecipeCopy is the behaviour without the button, for a menu item: the
 * confirmation and the "Copied" notice have to live outside the menu, which
 * closes (and may unmount) as soon as the item is chosen.
 */
export function useRecipeCopy(
  recipeId: string,
  target: "private" | "shared"
): { label: string; start: () => void; notice: ReactNode; dialog: ReactNode } {
  const [request, setRequest] = useState<BulkRequest | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  return {
    label: target === "private" ? "Copy to my Secret Stash" : "Copy to the House Jar",
    start: () => {
      setNotice(null);
      setRequest({ action: "copy", ids: [recipeId], target });
    },
    notice: notice && (
      <Alert variant="success" dismissible onClose={() => setNotice(null)}>
        {notice}
      </Alert>
    ),
    dialog: (
      <RecipeBulkConfirm
        request={request}
        onClose={() => setRequest(null)}
        onDone={(summary) => {
          setRequest(null);
          setNotice(
            summary.ok > 0
              ? `Copied to ${target === "private" ? "your Secret Stash" : "the House Jar"}. This page is still the original.`
              : summary.rows[0]?.reason ?? "Nothing was copied."
          );
        }}
      />
    ),
  };
}

export default function RecipeCopyButton({
  recipeId,
  target,
}: {
  recipeId: string;
  target: "private" | "shared";
}) {
  const copy = useRecipeCopy(recipeId, target);
  return (
    <>
      {copy.notice}
      <Button variant="outline-secondary" size="sm" onClick={copy.start}>
        {copy.label}
      </Button>
      {copy.dialog}
    </>
  );
}
