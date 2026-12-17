import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { householdScope } from "@/lib/permissions";
import { suspensionError } from "@/lib/households";
import { findEditableRecipe } from "@/lib/recipes";
import { createShareLink, deleteShareLink, getShareLink, householdSharingEnabled } from "@/lib/recipeShare";
import { logAuditEntry } from "@/lib/audit";

/**
 * A recipe's public link (see src/lib/recipeShare.ts).
 *
 *   GET     { enabled, link }: whether the household allows links, and this
 *           recipe's link ({ path, createdAt }) or null.
 *   POST    makes the link, or replaces the one there is: the old one stops
 *           working. Refused while the household has links turned off.
 *   DELETE  withdraws it. Allowed whatever the household setting, since
 *           withdrawing a link should never be blocked.
 *
 * Every verb needs the same permission as editing the recipe — an admin for a
 * House Jar recipe, the owner for a Secret Stash one — so the link is only
 * ever handed to people who could change what it shows.
 */

interface Params {
  params: Promise<{ id: string }>;
}

async function editable(id: string) {
  const session = await auth();
  if (!session?.user) return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) } as const;
  const householdId = householdScope(session.user);
  if (!householdId) return { error: NextResponse.json({ error: "Not found" }, { status: 404 }) } as const;
  const found = findEditableRecipe(session.user, householdId, id);
  if (!found.ok) return { error: NextResponse.json({ error: found.error }, { status: found.status }) } as const;
  return { user: session.user, householdId, recipe: found.recipe } as const;
}

export async function GET(_req: NextRequest, props: Params) {
  const ctx = await editable((await props.params).id);
  if ("error" in ctx) return ctx.error;
  return NextResponse.json({
    enabled: householdSharingEnabled(ctx.householdId),
    link: getShareLink(ctx.recipe.id),
  });
}

export async function POST(_req: NextRequest, props: Params) {
  const ctx = await editable((await props.params).id);
  if ("error" in ctx) return ctx.error;

  const suspended = suspensionError(ctx.householdId);
  if (suspended) return NextResponse.json({ error: suspended.error }, { status: suspended.status });

  if (!householdSharingEnabled(ctx.householdId)) {
    return NextResponse.json(
      { error: "Public recipe links are turned off for this household. An admin can turn them on in Back of House." },
      { status: 403 }
    );
  }

  const replacing = getShareLink(ctx.recipe.id) !== null;
  const link = createShareLink(ctx.householdId, ctx.recipe.id, ctx.user.id);
  logAuditEntry({
    userId: ctx.user.id,
    action: "recipe_share_create",
    newRecipeId: ctx.recipe.id,
    notes: replacing
      ? `Replaced the public link to "${ctx.recipe.name}"`
      : `Made a public link to "${ctx.recipe.name}"`,
  });
  return NextResponse.json({ enabled: true, link }, { status: 201 });
}

export async function DELETE(_req: NextRequest, props: Params) {
  const ctx = await editable((await props.params).id);
  if ("error" in ctx) return ctx.error;

  const suspended = suspensionError(ctx.householdId);
  if (suspended) return NextResponse.json({ error: suspended.error }, { status: suspended.status });

  if (deleteShareLink(ctx.recipe.id)) {
    logAuditEntry({
      userId: ctx.user.id,
      action: "recipe_share_revoke",
      oldRecipeId: ctx.recipe.id,
      notes: `Stopped sharing "${ctx.recipe.name}"`,
    });
  }
  return NextResponse.json({ enabled: householdSharingEnabled(ctx.householdId), link: null });
}
