import { z } from "zod";
import { MEAL_TYPES, RECIPE_MEAL_TYPES } from "@/db/schema";
import { isRealDate } from "@/lib/dates";
import { MAX_PLAN_NOTE_LENGTH, MAX_TEMPLATE_NAME_LENGTH } from "@/lib/planSlots";
import { MAX_CHANGES_PER_REQUEST, MAX_EXTRA_LENGTH } from "@/lib/shoppingChanges";

export const signupSchema = z
  .object({
    name: z.string().trim().min(1, "Name is required").max(200),
    email: z.string().trim().email("Enter a valid email address"),
    password: z.string().min(8, "Password must be at least 8 characters"),
    confirmPassword: z.string(),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });

export const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1, "Password is required"),
});

export const resendVerificationSchema = z.object({
  email: z.string().trim().email(),
});

// Admins can grant Member or Admin — never Global Admin (there's no UI
// path to grant that; it's fixed at bootstrap only).
export const adminAssignableRoleSchema = z.enum(["admin", "member"]);

export const adminManualAddUserSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(200),
  email: z.string().trim().email("Enter a valid email address"),
  role: adminAssignableRoleSchema,
  password: z.string().min(8, "Password must be at least 8 characters"),
});

export const adminInviteUserSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(200),
  email: z.string().trim().email("Enter a valid email address"),
  role: adminAssignableRoleSchema,
});

export const forgotPasswordSchema = z.object({
  email: z.string().trim().email("Enter a valid email address").max(320),
});

export const resetPasswordSchema = z
  .object({
    token: z.string().min(1, "That reset link is incomplete").max(200),
    password: z.string().min(8, "Password must be at least 8 characters").max(200),
    confirmPassword: z.string(),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });

export const acceptInviteSchema = z
  .object({
    token: z.string().min(1, "Missing invite token"),
    password: z.string().min(8, "Password must be at least 8 characters"),
    confirmPassword: z.string(),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });

// ---------------------------------------------------------------------------
// Self-service user preferences (/preferences). Every one of these operates
// on the logged-in user's OWN record only — none of them accepts a user id,
// deliberately: the id always comes from the server-side session.
// ---------------------------------------------------------------------------

export const profileNameSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(200),
});

export const emailChangeRequestSchema = z.object({
  email: z.string().trim().email("Enter a valid email address"),
  // Confirming with the current password is what stops a hijacked open
  // session from quietly moving the account to another address.
  currentPassword: z.string().min(1, "Current password is required"),
});

export const passwordChangeSchema = z
  .object({
    currentPassword: z.string().min(1, "Current password is required"),
    // Same rule as signupSchema — kept in lockstep deliberately.
    newPassword: z.string().min(8, "Password must be at least 8 characters"),
    confirmPassword: z.string(),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });

/** Asked again before anything that decides who can get into the account. */
export const currentPasswordSchema = z.object({
  currentPassword: z.string().min(1, "Current password is required"),
});

export const twoFactorCodeSchema = z.object({
  code: z.string().trim().min(1, "Enter the code from your app").max(20, "That isn't a code from the app"),
});

export const signupSettingsSchema = z.object({ closed: z.boolean() });

export const themePreferenceSchema = z.object({
  theme: z.enum(["light", "dark", "system"]),
});

/**
 * Derived from RECIPE_MEAL_TYPES rather than repeating it.
 *
 * This list was written out by hand here, which meant adding "dessert" to the
 * schema and the form left the API still rejecting it: the checkbox saved
 * nothing and the form showed a state it would not let you create. Deriving it
 * makes that class of drift impossible.
 */
export const recipeMealTypeSchema = z.enum(RECIPE_MEAL_TYPES);

/** Grams of one macronutrient per serving: a whole number, 0–2,000. */
function nutritionGrams(label: string) {
  return z.coerce
    .number()
    .int(`${label} must be a whole number of grams`)
    .min(0, `${label} can't be negative`)
    .max(2000, `${label} per serving can be at most 2,000 g`)
    .nullable()
    .optional();
}

export const recipeSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(300),
  // Optional on purpose. A recipe you can shake for is often just a name -
  // "Leftovers", "Fish and chips", something you already know how to cook.
  // Requiring the full write-up turns adding one into a chore and stops the
  // jar getting filled. Stored as "" rather than NULL to keep the existing
  // NOT NULL columns, so no migration and no null-handling downstream.
  // Generous — a long scraped recipe is a few thousand characters — but
  // bounded, so one request cannot post megabytes into a row every page reads.
  ingredients: z.string().trim().max(20000, "Ingredients are limited to 20,000 characters").optional().default(""),
  instructions: z.string().trim().max(50000, "The method is limited to 50,000 characters").optional().default(""),
  prepTimeMinutes: z.coerce.number().int().min(0).nullable().optional(),
  cookTimeMinutes: z.coerce.number().int().min(0).nullable().optional(),
  servings: z.coerce.number().int().min(0).nullable().optional(),
  // Nutrition PER SERVING, all optional. Upper bounds are "no real serving is
  // this", there to catch a typo (or a site's per-recipe total) rather than to
  // judge anyone's dinner. Absent (undefined) and null differ on update: see
  // PUT /api/recipes/[id], which keeps the stored value for a client that
  // does not know these fields exist.
  caloriesPerServing: z.coerce
    .number()
    .int("Calories must be a whole number")
    .min(0, "Calories can't be negative")
    .max(20000, "Calories per serving can be at most 20,000")
    .nullable()
    .optional(),
  proteinGrams: nutritionGrams("Protein"),
  carbsGrams: nutritionGrams("Carbs"),
  fatGrams: nutritionGrams("Fat"),
  // Still typed as one comma-separated string: the recipe form is
  // deliberately unchanged, and parseTagInput (src/lib/tags.ts) splits it
  // into rows. An array is accepted too, for API clients.
  tags: z
    .union([z.string(), z.array(z.string())])
    .optional()
    .default("")
    .transform((v) => (Array.isArray(v) ? v.join(",") : v)),
  sourceUrl: z
    .union([z.string().trim().url(), z.literal("")])
    .nullable()
    .optional(),
  notes: z.string().trim().max(10000, "Notes are limited to 10,000 characters").nullable().optional(),
  visibility: z.enum(["shared", "private"]).default("shared"),
  mealType: z
    .array(recipeMealTypeSchema)
    .min(1, "Pick at least one meal type")
    .default(["any"])
    // "any" already means every slot, so pairing it with specific meals is
    // either redundant or contradictory. Collapse it here as well as in the
    // form, so an API client cannot store ["any","dinner"] and leave the UI
    // showing a state it will not let you create.
    //
    // "dessert" survives the collapse. It is a category, not a slot — it says
    // what a recipe IS, where the others say when it may be planned — so
    // ["any","dessert"] is a perfectly coherent trifle, not a contradiction.
    // Collapsing it away would have silently unticked Dessert on save.
    .transform((v) => {
      if (!v.includes("any")) return v;
      return v.includes("dessert") ? ["any" as const, "dessert" as const] : ["any" as const];
    }),
});

// ---------------------------------------------------------------------------
// Tag management (/api/tags). A tag has no owner and no visibility of its
// own — which recipes an edit reaches is decided server-side from the
// session user's existing recipe permissions (see src/lib/tags.ts), so none
// of these schemas carries a user id or a scope.
// ---------------------------------------------------------------------------

export const tagNameSchema = z
  .string()
  .trim()
  .min(1, "Enter a tag name")
  .max(60, "Tag names are limited to 60 characters");

export const createTagSchema = z.object({ name: tagNameSchema });

export const updateTagSchema = z.object({
  name: tagNameSchema,
  // Renaming onto a name that already exists MERGES the two tags. The
  // client must have shown that and had it confirmed; without this flag the
  // route refuses with 409 rather than merging on a guess.
  confirmMerge: z.boolean().default(false),
});

export const scopeSchema = z.enum(["shared", "private"]);
/**
 * The three plan SLOTS. Deliberately not RECIPE_MEAL_TYPES: "any" and
 * "dessert" describe a recipe, not a place on the calendar, and neither is
 * somewhere a meal can be planned. Derived from MEAL_TYPES for the same
 * anti-drift reason as recipeMealTypeSchema above.
 */
export const mealTypeSchema = z.enum(MEAL_TYPES);

export const planEntrySchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date"),
  /**
   * The recipes the slot should contain afterwards, in order. An empty array
   * clears it.
   *
   * `recipeId` (a single nullable id) is still accepted so a client that has
   * not been reloaded since the deploy keeps working rather than failing
   * validation mid-edit; it is normalised into `recipeIds` below.
   */
  recipeIds: z.array(z.string()).optional(),
  recipeId: z.string().nullable().optional(),
  /**
   * Words instead of recipes ("Eating out"). When non-blank the slot becomes
   * this note and `recipeIds` is ignored; blank or absent, the slot holds
   * `recipeIds` and any note is removed. See setPlanEntry.
   */
  note: z
    .string()
    .trim()
    .max(MAX_PLAN_NOTE_LENGTH, `Keep a note to ${MAX_PLAN_NOTE_LENGTH} characters.`)
    .nullable()
    .optional(),
  scope: scopeSchema.default("shared"),
  mealType: mealTypeSchema,
  userId: z.string().nullable().optional(),
})
  .transform((value) => ({
    ...value,
    recipeIds:
      value.recipeIds ?? (value.recipeId ? [value.recipeId] : []),
  }));

export const spinTodaySchema = z.object({
  mealTypes: z.array(mealTypeSchema).min(1, "Pick at least one meal"),
  /**
   * Also pick a dessert. Separate from `mealTypes` because a dessert is not a
   * slot of its own — it joins whichever ticked meal it follows.
   */
  includeDessert: z.boolean().default(false),
  scope: scopeSchema.default("shared"),
  userId: z.string().nullable().optional(),
  force: z.boolean().default(false),
  /**
   * Narrow what the spin may pick from, beyond meal type. All optional, and
   * absent means no narrowing — so an older client sending none of these gets
   * the spin it always got. See RecipePoolFilter in src/lib/plan.ts.
   */
  tags: z.array(z.string().trim().min(1).max(100)).max(20).default([]),
  tagMatch: z.enum(["any", "all"]).default("all"),
  /** Only the spinner's own starred recipes. */
  favoritesOnly: z.boolean().default(false),
});

const shoppingDate = z.string().refine(isRealDate, "Invalid date");
/** An id the browser made up for something it added, or one the server did. */
const shoppingItemId = z.string().regex(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/, "Invalid item");
/**
 * How long ago a change was made: hours, for a phone that had no signal. Kept
 * to a sensible past, so a clock set wrong can't date one before everything.
 */
const ageMs = z.number().finite().transform((ms) => Math.min(Math.max(0, ms), 90 * 24 * 60 * 60 * 1000));

/** One change to a shopping list; see src/lib/shoppingChanges.ts. */
export const shoppingChangeSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("line"),
    date: shoppingDate,
    mealType: mealTypeSchema,
    // Which recipe in the slot this line belongs to. Required: without it, two
    // recipes in one slot that share an ingredient tick each other off.
    recipeId: z.string().min(1, "Recipe is required").max(100),
    ingredientText: z.string().trim().min(1, "Ingredient text is required").max(5000),
    onHand: z.boolean(),
    ageMs,
  }),
  z.object({ kind: z.literal("extra"), id: shoppingItemId, onHand: z.boolean(), ageMs }),
  z.object({
    kind: z.literal("add"),
    id: shoppingItemId,
    /** Any date in the week the item belongs to. */
    week: shoppingDate,
    text: z.string().trim().min(1, "Enter something to add.").max(MAX_EXTRA_LENGTH),
    ageMs,
  }),
  z.object({ kind: z.literal("remove"), id: shoppingItemId, ageMs }),
]);

/**
 * The changes are checked one at a time by the route, so that one it can't
 * make sense of is refused by itself and the rest still go through.
 */
export const shoppingChangesSchema = z.object({
  /** Who made them, which has to be who is signed in now. */
  account: z.string().max(100),
  changes: z.array(z.unknown()).min(1, "Nothing to update.").max(MAX_CHANGES_PER_REQUEST),
  scope: scopeSchema.default("shared"),
  userId: z.string().nullable().optional(),
});

/** A food key as src/lib/ingredientParse.ts makes them: lower-case words. */
export const foodKeySchema = z
  .string()
  .trim()
  .min(1, "Which food?")
  .max(200)
  .regex(/^[a-z]+(?: [a-z]+)*$/, "Invalid food key");

export const pantryStapleSchema = z.object({
  name: z.string().trim().min(1, "Enter something you always have.").max(80, "Keep it under 80 characters."),
});

// Admin SMTP settings form. All fields optional/blank-able: a blank
// smtpHost means "no DB override, fall back to env vars" (see
// src/lib/mail.ts); a blank smtpPassword on PUT means "leave the
// currently-stored password unchanged" (never overwrite with empty).
export const smtpSettingsSchema = z.object({
  smtpHost: z.string().trim().max(255).default(""),
  smtpPort: z.coerce.number().int().min(1).max(65535).nullable().optional(),
  smtpUser: z.string().trim().max(255).default(""),
  smtpPassword: z.string().default(""),
  smtpFrom: z.string().trim().max(255).default(""),
});

export const smtpTestEmailSchema = z.object({
  to: z.string().trim().email("Enter a valid email address"),
});

export const calendarProviderSchema = z.enum(["google", "caldav"]);

// Admin-level Google OAuth CLIENT credentials (deployment plumbing, the
// same category as the SMTP settings above — and the only calendar config
// an admin owns). `clientSecret` follows the same rule as smtpPassword:
// blank on PUT means "keep the currently-stored secret unchanged", never
// overwrite with empty.
export const googleOauthSettingsSchema = z.object({
  clientId: z.string().trim().max(500).default(""),
  clientSecret: z.string().default(""),
  enabled: z.boolean().default(false),
});

// ---------------------------------------------------------------------------
// Per-user calendar sync targets (/api/calendar/**). Like the preferences
// schemas above, NONE of these accepts a user id — the owner always comes
// from the server-side session. A target is addressed by its own id, and
// the route resolves it with getOwnedTarget(sessionUserId, targetId), so a
// borrowed id from another user simply fails to resolve.
// ---------------------------------------------------------------------------

/**
 * Connecting a CalDAV server (/api/calendar/caldav/connect).
 *
 * Only shape is checked here. The URL's *safety* — https-only, no
 * embedded credentials, not pointed at an internal address — is enforced
 * server-side in src/lib/calendar/caldavUrl.ts, because part of it needs
 * DNS and none of it should be trusted to a client-side check.
 *
 * `password` follows the smtpPassword convention: blank means "keep the
 * stored one", so editing a URL never requires re-typing the secret.
 */
export const caldavConnectSchema = z.object({
  serverUrl: z.string().trim().min(1, "Enter your CalDAV server URL").max(500),
  username: z.string().trim().min(1, "Enter your CalDAV username").max(300),
  password: z.string().max(1000).default(""),
});

export const calendarTargetSchema = z.object({
  scope: scopeSchema,
  // Which connected account the target belongs to. A user may have both a
  // Google and a CalDAV account; UNIQUE(userId, scope) still means one
  // target per plan, so this says which provider that one target uses.
  provider: calendarProviderSchema.default("google"),
  // null / "" means "Don't sync this plan" — removes the target.
  calendarId: z.string().trim().max(500).nullable().default(null),
  calendarName: z.string().trim().max(300).nullable().optional(),
  includeDetail: z.boolean().default(false),
  enabled: z.boolean().default(true),
});

/**
 * The read-back overlay opt-in. A single boolean and nothing else: there
 * is deliberately no user id here, and no per-calendar variant — the
 * choice is "show me my own events on my plan grid, or don't".
 */
export const calendarOverlaySchema = z.object({
  enabled: z.boolean(),
});

export const calendarSyncNowSchema = z.object({
  scope: scopeSchema,
  week: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date")
    .optional(),
});

const planDateSchema = z.string().refine(isRealDate, "Give the date as YYYY-MM-DD.");

export const spinWeekSchema = z.object({
  /** Any day of the week to fill. This week when not given. */
  weekOf: planDateSchema.optional(),
  mealTypes: z.array(mealTypeSchema).min(1, "Pick at least one meal"),
  /**
   * Also pick a dessert. Separate from `mealTypes` because a dessert is not a
   * slot of its own — it joins whichever ticked meal it follows.
   */
  includeDessert: z.boolean().default(false),
  scope: scopeSchema.default("shared"),
  userId: z.string().nullable().optional(),
  overwriteExisting: z.boolean().default(false),
  /**
   * Narrow what the spin may pick from, beyond meal type. All optional, and
   * absent means no narrowing — so an older client sending none of these gets
   * the spin it always got. See RecipePoolFilter in src/lib/plan.ts.
   */
  tags: z.array(z.string().trim().min(1).max(100)).max(20).default([]),
  tagMatch: z.enum(["any", "all"]).default("all"),
  /** Only the spinner's own starred recipes. */
  favoritesOnly: z.boolean().default(false),
});

/**
 * A saved /plan dashboard arrangement.
 *
 * Note what is NOT in this schema: a user id. The owner of a layout is
 * always the session user, so there is no field here a client could use to
 * aim a write at somebody else's board. An unknown extra key (including a
 * hopeful "userId") is dropped by Zod's default object stripping and never
 * reaches the store.
 *
 * The shape is validated loosely on purpose — reconcileLayout in
 * src/lib/dashboard/widgets.ts is the thing that clamps geometry, drops
 * unknown widget ids and fills in missing ones. This only rejects input that
 * is not structurally a layout at all.
 */
export const dashboardLayoutSchema = z.object({
  items: z
    .array(
      z.object({
        i: z.string(),
        x: z.number(),
        y: z.number(),
        w: z.number(),
        h: z.number(),
      })
    )
    .max(50),
  hidden: z.array(z.string()).max(50).default([]),
});

/**
 * A repeating-meal rule (src/lib/recurring.ts), as the /plan/repeating page
 * sends it. A rule plans exactly one thing: a recipe, or a tag to rotate
 * through.
 */
export const recurringRuleSchema = z
  .object({
    scope: scopeSchema.default("shared"),
    userId: z.string().nullable().optional(),
    weekday: z.number().int().min(0).max(6),
    mealType: mealTypeSchema,
    recipeId: z.string().min(1).nullable().optional(),
    tag: z.string().trim().min(1).max(100).nullable().optional(),
    everyWeeks: z.number().int().min(1).max(8).default(1),
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid start date"),
    endDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid end date")
      .nullable()
      .optional(),
    enabled: z.boolean().default(true),
  })
  .transform((value) => ({
    ...value,
    recipeId: value.recipeId ?? null,
    tag: value.recipeId ? null : (value.tag ?? null),
    endDate: value.endDate || null,
  }))
  .refine((value) => Boolean(value.recipeId || value.tag), {
    message: "Choose a recipe or a tag to rotate through.",
  })
  .refine((value) => !value.endDate || value.endDate >= value.startDate, {
    message: "The end date is before the start date.",
  });

// ---------------------------------------------------------------------------
// Moving meals, copying a week, and saved weeks (src/lib/planWeek.ts).
//
// Which calendar is named the way every other plan route names it — `scope`
// plus `userId` for a private plan — with `targetUserId` accepted as the same
// thing. Either way it is only a request: resolvePlanContext decides whether
// the session may see or change that calendar.
// ---------------------------------------------------------------------------

const planCalendarFields = {
  scope: scopeSchema.default("shared"),
  userId: z.string().nullable().optional(),
  targetUserId: z.string().nullable().optional(),
};

/** The private calendar's owner, from whichever of the two names was sent. */
export function calendarOwnerParam(value: { userId?: string | null; targetUserId?: string | null }) {
  return value.userId || value.targetUserId || null;
}

export const planMoveSchema = z.object({
  ...planCalendarFields,
  /** The plan entry to move: one recipe in a slot, or a slot's note. */
  entryId: z.string().min(1).max(100),
  toDate: planDateSchema,
  toMealType: mealTypeSchema,
});

export const planCopyWeekSchema = z.object({
  ...planCalendarFields,
  /** Any day of the week to fill; the week before it is the one copied. */
  weekOf: planDateSchema,
});

export const planTemplateCreateSchema = z.object({
  ...planCalendarFields,
  name: z
    .string()
    .trim()
    .min(1, "Give the week a name.")
    .max(MAX_TEMPLATE_NAME_LENGTH, `Keep the name to ${MAX_TEMPLATE_NAME_LENGTH} characters.`),
  /** Any day of the week to save. */
  weekOf: planDateSchema,
});

/** The template's own calendar is the target; only the week is chosen. */
export const planTemplateApplySchema = z.object({
  weekOf: planDateSchema,
});
