import { randomBytes, randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { households, recipeShareLinks, recipes, type Recipe } from "@/db/schema";

/**
 * Public, read-only links to one recipe: /s/<token>.
 *
 * Two switches must both be on for a link to open: the household's
 * `recipeSharing` setting, which a household admin turns on, and the link
 * itself, which someone who may edit the recipe makes. Turning the setting
 * off stops every link in the household at once without deleting them;
 * deleting a link (or replacing it with a new one) withdraws that one for good.
 *
 * A link opens nothing but its recipe. The public page and photo route look
 * the recipe up through findSharedRecipe and nothing else, never take a recipe
 * or household id from the request, and show none of the household around it:
 * no names, ratings, plan or other recipes.
 *
 * Who may make or withdraw a link is the caller's check (findEditableRecipe).
 * Nothing here knows who is asking.
 */

/** 24 random bytes: 192 bits, 32 URL-safe characters. Unguessable, short enough to paste. */
const TOKEN_BYTES = 24;
/** What a token looks like, so junk never reaches the database. */
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{32}$/;

export interface ShareLinkView {
  /** The path of the public page, "/s/<token>". The page adds its own origin. */
  path: string;
  createdAt: string;
}

function view(row: { token: string; createdAt: Date }): ShareLinkView {
  return { path: sharePath(row.token), createdAt: row.createdAt.toISOString() };
}

export function sharePath(token: string): string {
  return `/s/${token}`;
}

/** Whether this household lets recipes be shared at all. */
export function householdSharingEnabled(householdId: string): boolean {
  return Boolean(
    db.select({ on: households.recipeSharing }).from(households).where(eq(households.id, householdId)).get()?.on
  );
}

/** The recipe's current link, if it has one. The caller has checked it may see it. */
export function getShareLink(recipeId: string): ShareLinkView | null {
  const row = db
    .select({ token: recipeShareLinks.token, createdAt: recipeShareLinks.createdAt })
    .from(recipeShareLinks)
    .where(eq(recipeShareLinks.recipeId, recipeId))
    .get();
  return row ? view(row) : null;
}

/**
 * Makes the recipe's link, or replaces the one it has. Replacing is how a
 * link that went further than meant is withdrawn: the old token stops
 * resolving the moment this commits, and the new one is all that works.
 */
export function createShareLink(householdId: string, recipeId: string, actingUserId: string): ShareLinkView {
  const row = {
    id: randomUUID(),
    householdId,
    recipeId,
    token: randomBytes(TOKEN_BYTES).toString("base64url"),
    createdByUserId: actingUserId,
    createdAt: new Date(),
  };
  db.transaction((tx) => {
    tx.delete(recipeShareLinks).where(eq(recipeShareLinks.recipeId, recipeId)).run();
    tx.insert(recipeShareLinks).values(row).run();
  });
  return view(row);
}

/** Withdraws the recipe's link. False if it had none. */
export function deleteShareLink(recipeId: string): boolean {
  return db.delete(recipeShareLinks).where(eq(recipeShareLinks.recipeId, recipeId)).run().changes > 0;
}

/**
 * The recipe a token opens, or undefined: unknown token, the household has
 * sharing off, or the household is suspended. All three look the same to the
 * caller (a plain 404), so a link that stopped working says nothing about why.
 *
 * Suspended households' links are closed even though suspension otherwise
 * leaves reading alone: members reading their own recipes is one thing, the
 * deployment serving them to the public on the household's behalf is the part
 * an operator who suspends a household most needs to stop.
 *
 * The link's household must also be the recipe's own. They always are, since
 * the link is made through the recipe, but the public side checks rather than
 * assumes.
 */
export function findSharedRecipe(token: string): Recipe | undefined {
  if (!TOKEN_PATTERN.test(token)) return undefined;
  const row = db
    .select({ recipe: recipes })
    .from(recipeShareLinks)
    .innerJoin(recipes, eq(recipes.id, recipeShareLinks.recipeId))
    .innerJoin(households, eq(households.id, recipeShareLinks.householdId))
    .where(
      and(
        eq(recipeShareLinks.token, token),
        eq(recipes.householdId, recipeShareLinks.householdId),
        eq(households.recipeSharing, true),
        eq(households.suspended, false)
      )
    )
    .get();
  return row?.recipe;
}
