import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { auditLog, users, type Scope } from "@/db/schema";

export type AuditAction =
  | "spin_today"
  | "spin_week"
  | "manual_set"
  | "manual_clear"
  // A repeating meal placed in, or taken back out of, the plan. Recorded as
  // the rule's creator (see actingUserFor in src/lib/recurring.ts), with the
  // rule named in `notes`, since no one clicked anything at that moment.
  | "plan_recurring"
  // Repeating-meal rules themselves, made and changed on /plan/repeating.
  | "recurring_create"
  | "recurring_update"
  | "recurring_delete"
  // Meals an assistant suggested (/api/mcp): the suggestion arriving, recorded
  // as the token's owner with the token named in `notes`; a person turning it
  // down; and each meal placed when a person accepts, recorded as them.
  | "suggestion_create"
  | "suggestion_dismiss"
  | "plan_suggested"
  | "recipe_create"
  // A bulk import writes one row for the batch rather than one per recipe.
  // Forty recipe_create rows from a single action bury the log; each recipe
  // still carries its own createdByUserId and createdAt, which is where a
  // single recipe's provenance belongs anyway.
  | "recipe_import"
  // Bulk actions from the recipe list, one row per batch for the same reason
  // as recipe_import. `notes` names the recipes, since a batch row that only
  // says "deleted 6" leaves nobody able to find out which six.
  | "recipe_bulk_delete"
  | "recipe_copy"
  | "recipe_bulk_tag"
  | "recipe_update"
  | "recipe_delete"
  // Photos are added and removed one at a time, so one row each. Reordering
  // (choosing the cover) is not logged: it changes nothing but which comes first.
  | "recipe_photo_add"
  | "recipe_photo_delete"
  | "permission_change"
  // Tag vocabulary changes made from /tags. A tag edit only ever touches
  // recipes the actor may already edit, so `notes` records how many recipes
  // actually changed and how many were left alone by the permission rule.
  | "tag_create"
  | "tag_rename"
  | "tag_merge"
  | "tag_delete"
  | "tag_bulk_delete"
  // Per-user calendar connection lifecycle. `userId` and `targetUserId`
  // are always the same person — these are self-service actions, and no
  // admin has any path to another user's calendar connection. `notes`
  // carries only non-secret context (provider, calendar id, outcome) —
  // never tokens, never event contents.
  | "calendar_connect"
  | "calendar_update"
  | "calendar_disconnect"
  | "calendar_resync"
  // Admin-level OAuth *client* configuration (deployment plumbing, same
  // category as SMTP settings). `notes` never carries the client secret.
  | "calendar_oauth_config"
  // Household lifecycle. A rename can come from either admin; the rest are the
  // platform operator's, and their rows carry no household (the operator has
  // none), so they appear in no household's log — deliberately. What an
  // operator does to a household is deployment history, not family history.
  | "household_create"
  | "household_rename"
  | "household_suspend"
  | "household_delete"
  // Self-service preference changes (/preferences). `userId` and
  // `targetUserId` are always the same user — these are never admin actions.
  // `notes` carries only non-secret context: never a password, never a
  // pending-email token.
  | "profile_update"
  | "email_change_request"
  | "email_change_confirm"
  | "email_change_cancel"
  | "password_change"
  // "Forgot password". The request row is written only when an account was
  // actually found, so the log never records guesses at other addresses.
  | "password_reset_request"
  | "password_reset"
  | "theme_change"
  // API tokens (/preferences → API tokens). `notes` names the token and its
  // scope, never the token itself. Changes made WITH a token keep their own
  // action (spin_today, …) and say "via API token …" in `notes`.
  | "api_token_create"
  | "api_token_revoke"
  // A household admin changing the time zone or turning API access on or off.
  | "household_settings";

export interface LogAuditEntryInput {
  userId: string;
  action: AuditAction;
  scope?: Scope | null;
  targetUserId?: string | null;
  date?: string | null;
  mealType?: string | null;
  oldRecipeId?: string | null;
  newRecipeId?: string | null;
  notes?: string | null;
}

/**
 * Records an audit_log row. Called from every plan-entry / recipe write path.
 *
 * The household is looked up from the acting user rather than passed in.
 * There is no path by which a user writes an audit row about another
 * household — that is the point of the scoping everywhere else — so deriving
 * it here is both always right and impossible for a caller to get wrong,
 * which is worth one indexed lookup on a write path.
 *
 * Null for a platform operator: deployment-level actions (SMTP, the OAuth
 * client) belong to no household, and no household's audit log should list
 * them.
 */
export function logAuditEntry(input: LogAuditEntryInput) {
  const actor = db
    .select({ householdId: users.householdId })
    .from(users)
    .where(eq(users.id, input.userId))
    .get();

  db.insert(auditLog)
    .values({
      id: randomUUID(),
      householdId: actor?.householdId ?? null,
      userId: input.userId,
      action: input.action,
      scope: input.scope ?? null,
      targetUserId: input.targetUserId ?? null,
      date: input.date ?? null,
      mealType: input.mealType ?? null,
      oldRecipeId: input.oldRecipeId ?? null,
      newRecipeId: input.newRecipeId ?? null,
      notes: input.notes ?? null,
    })
    .run();
}
