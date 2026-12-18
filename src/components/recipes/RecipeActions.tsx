"use client";

import { useState } from "react";
import Link from "next/link";
import { CopyPlus, Pencil, Share2 } from "lucide-react";
import OverflowMenu from "@/components/ui/OverflowMenu";
import type { ShareLinkView } from "@/lib/recipeShare";
import { useRecipeCopy } from "./RecipeCopyButton";
import RecipeShareSheet from "./RecipeShareSheet";

/**
 * The recipe page's housekeeping, top right: Edit for the people who may, and
 * the rarer things (Share, Copy to …) behind "⋯". Cooking — Start cooking,
 * We made it — is the page's main business and has its own bar; these are
 * kept apart from it and quieter, so the one solid button is the one to press.
 *
 * Each is passed only when the person may use it (the page checks, and the
 * server checks again); with none of them this draws nothing.
 */
export default function RecipeActions({
  recipeId,
  recipeName,
  editable,
  share,
  copyTarget,
}: {
  recipeId: string;
  recipeName: string;
  editable: boolean;
  /** Present when the Share sheet may be offered at all. */
  share: { enabled: boolean; initialLink: ShareLinkView | null; isAdmin: boolean } | null;
  copyTarget: "private" | "shared" | null;
}) {
  const [shareOpen, setShareOpen] = useState(false);
  // The hook needs a target even when copying isn't offered; nothing it
  // returns is drawn then.
  const copy = useRecipeCopy(recipeId, copyTarget ?? "private");

  if (!editable && !share && !copyTarget) return null;

  return (
    <>
      <div className="pickl-recipe-manage">
        {editable && (
          <Link href={`/recipes/${recipeId}/edit`} className="btn btn-sm btn-outline-secondary">
            <Pencil size={14} className="me-1" aria-hidden="true" />
            Edit
          </Link>
        )}
        {(share || copyTarget) && (
          <OverflowMenu label={`More actions for ${recipeName}`}>
            {share && (
              <OverflowMenu.Item as="button" onClick={() => setShareOpen(true)}>
                <Share2 size={16} aria-hidden="true" />
                Share…
              </OverflowMenu.Item>
            )}
            {copyTarget && (
              <OverflowMenu.Item as="button" onClick={copy.start}>
                <CopyPlus size={16} aria-hidden="true" />
                {copy.label}…
              </OverflowMenu.Item>
            )}
          </OverflowMenu>
        )}
      </div>
      {copyTarget && copy.notice && <div className="w-100">{copy.notice}</div>}
      {copyTarget && copy.dialog}
      {share && (
        <RecipeShareSheet
          recipeId={recipeId}
          recipeName={recipeName}
          enabled={share.enabled}
          initialLink={share.initialLink}
          isAdmin={share.isAdmin}
          show={shareOpen}
          onClose={() => setShareOpen(false)}
        />
      )}
    </>
  );
}
