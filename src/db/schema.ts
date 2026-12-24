import { sqliteTable, text, integer, unique, index, blob } from "drizzle-orm/sqlite-core";
import { relations } from "drizzle-orm";

/**
 * A user's role WITHIN their household.
 *
 * "admin" is a household administrator: they manage their own household's
 * members and settings. It is deliberately not a platform role — see
 * `users.isGlobalAdmin` for that, and the note on `households` for why the two
 * are kept apart.
 */
export const ROLES = ["admin", "member"] as const;
export type Role = (typeof ROLES)[number];

export const SCOPES = ["shared", "private"] as const;
export type Scope = (typeof SCOPES)[number];

export const MEAL_TYPES = ["breakfast", "lunch", "dinner"] as const;
export type MealType = (typeof MEAL_TYPES)[number];

/**
 * What a recipe is eligible for. "any" means every meal slot.
 *
 * "dessert" is a CATEGORY, not a fourth slot. A dessert is planned into an
 * ordinary breakfast/lunch/dinner slot alongside the main — which is why
 * MEAL_TYPES above still has three entries — and is told apart there by
 * colour rather than by living in a column of its own. A column would have
 * stood empty on most days and cost the plan grid a quarter of its width.
 */
export const RECIPE_MEAL_TYPES = [
  "breakfast",
  "lunch",
  "dinner",
  "any",
  "dessert",
] as const;
export type RecipeMealType = (typeof RECIPE_MEAL_TYPES)[number];

/** Comma-separated meal types, as stored on `recipes.mealType`. */
export function parseRecipeMealTypes(value: string): string[] {
  return value
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
}

/**
 * Whether a recipe is a dessert.
 *
 * Deliberately "is tagged dessert" rather than "is ONLY tagged dessert": a
 * trifle marked both `dessert` and `any` is still a dessert, and should read
 * as one wherever it is planned.
 */
export function isDessertRecipe(recipe: { mealType: string }): boolean {
  return parseRecipeMealTypes(recipe.mealType).includes("dessert");
}

export const VISIBILITIES = ["shared", "private"] as const;
export type Visibility = (typeof VISIBILITIES)[number];

export const THEME_PREFERENCES = ["light", "dark", "system"] as const;
export type ThemePreference = (typeof THEME_PREFERENCES)[number];

/**
 * A household: one family's recipes, plans, tags and shopping lists.
 *
 * ---------------------------------------------------------------------------
 * Two kinds of administrator, kept apart on purpose
 * ---------------------------------------------------------------------------
 * A HOUSEHOLD admin (`users.role = 'admin'`) runs one household: its members,
 * its shared recipes, its settings. A PLATFORM admin
 * (`users.isGlobalAdmin`) runs the deployment: households as objects,
 * SMTP, the OAuth client, diagnostics.
 *
 * A platform admin is NOT a super-user over household contents. They can
 * create, rename, suspend and delete a household, and see how much of it there
 * is, but not read the recipes or plans inside one they are not a member of.
 *
 * That is enforced structurally rather than by remembering a check: every
 * household-scoped query filters on the CALLER's `householdId`, so an operator
 * with no membership in a household matches no rows there. There is no code
 * path that says "unless you are the global admin", because a rule written
 * that way is one forgotten `if` away from leaking another family's data.
 *
 * A self-hosted single-family deployment is simply one household, so nothing
 * about that case changes.
 */
export const households = sqliteTable("households", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  /**
   * A suspended household can still be signed into but not written to, so an
   * operator can stop a runaway or unpaid tenant without destroying anything.
   */
  suspended: integer("suspended", { mode: "boolean" }).notNull().default(false),
  /**
   * IANA zone ("Europe/London") that decides what "today" means for requests
   * with no browser behind them — the /api/v1 endpoints Home Assistant calls.
   * A browser reports its own zone (see src/lib/viewerToday.ts), so this is
   * only the answer when there is nobody to ask. Null means the server's zone.
   */
  timeZone: text("time_zone"),
  /**
   * Whether members may create API tokens, and whether existing ones work.
   * Off by default: a token is a credential that lives in another system's
   * config file, so a household opts in. Turning it off disables every token
   * at once without deleting them.
   */
  apiAccess: integer("api_access", { mode: "boolean" }).notNull().default(false),
  /**
   * Whether recipes may be shared by public link (recipe_share_links). Off by
   * default, like apiAccess: a public link puts a recipe where anyone holding
   * the URL can read it, so a household admin opts in. Turning it off stops
   * every existing link from opening without deleting them.
   */
  recipeSharing: integer("recipe_sharing", { mode: "boolean" }).notNull().default(false),
  createdAt: integer("created_at", { mode: "timestamp" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export type Household = typeof households.$inferSelect;

export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  /**
   * The household this user belongs to.
   *
   * Nullable for exactly one reason: a platform operator who administers the
   * deployment without belonging to any family. Every household-scoped query
   * requires it, so such an account sees no household content anywhere —
   * which is the privacy guarantee, expressed as an absence rather than a
   * check.
   */
  householdId: text("household_id").references(() => households.id, {
    onDelete: "cascade",
  }),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  emailVerified: integer("email_verified", { mode: "timestamp" }),
  verificationToken: text("verification_token"),
  verificationTokenExpires: integer("verification_token_expires", {
    mode: "timestamp",
  }),
  // 'admin' | 'member'. The very first user ever created is bootstrapped as admin.
  role: text("role").notNull().default("member"),
  // Set only on the very first user ever created, alongside role: 'admin'.
  // Fixed permanently at bootstrap — never granted or revoked afterward.
  // The global admin's role/active status can never be changed via the
  // admin API, guaranteeing the system always has at least one admin.
  isGlobalAdmin: integer("is_global_admin", { mode: "boolean" })
    .notNull()
    .default(false),
  // Deactivated users cannot log in.
  active: integer("active", { mode: "boolean" }).notNull().default(true),
  // Set when an admin invites this user by email (pending account, not yet
  // activated). Distinct from verificationToken/-Expires (self-signup email
  // verification) to avoid ambiguity between the two flows — see
  // /api/invite/accept.
  inviteToken: text("invite_token"),
  inviteTokenExpires: integer("invite_token_expires", {
    mode: "timestamp",
  }),
  // "Forgot password": a SHA-256 of the emailed token, never the token
  // itself, so a copy of the database cannot be used to reset anyone's
  // password. One live reset per account; a new request replaces it.
  resetTokenHash: text("reset_token_hash"),
  resetTokenExpires: integer("reset_token_expires", { mode: "timestamp" }),
  // When the password last changed. Any session issued before this moment is
  // ended on its next request (see the jwt callback in src/lib/auth.ts), so a
  // reset or a change signs out every other device.
  passwordChangedAt: integer("password_changed_at", { mode: "timestamp" }),
  // Two-factor sign-in (src/lib/twoFactor.ts), off until this person turns it
  // on. The secret their authenticator app holds, encrypted like the SMTP
  // password because checking a code needs the plaintext.
  totpSecretEncrypted: text("totp_secret_encrypted"),
  totpEnabledAt: integer("totp_enabled_at", { mode: "timestamp" }),
  // The 30-second step of the last code accepted. A code at or before it is
  // refused, so one read over a shoulder can't be used again.
  totpLastStep: integer("totp_last_step"),
  // JSON array of SHA-256 hashes of the unused recovery codes.
  totpRecoveryCodes: text("totp_recovery_codes"),
  // Per-user permission: whether this (non-admin) user can view/edit the
  // shared household calendar. Admins always have full access; this only
  // gates members. Toggled by an admin from /admin.
  canAccessSharedCalendar: integer("can_access_shared_calendar", {
    mode: "boolean",
  })
    .notNull()
    .default(true),
  // Self-service email change (see /api/preferences/email). Deliberately a
  // THIRD, separate token pair from verificationToken (self-signup) and
  // inviteToken (admin invite): all three can legitimately be outstanding at
  // once, and reusing either would make it ambiguous which flow a token
  // belongs to. `email` stays the live login address until the link sent to
  // `pendingEmail` is consumed, so a typo can never lock a user out.
  pendingEmail: text("pending_email"),
  pendingEmailToken: text("pending_email_token"),
  pendingEmailTokenExpires: integer("pending_email_token_expires", {
    mode: "timestamp",
  }),
  // 'light' | 'dark' | 'system'. Mirrors the browser-local
  // `dinner-planner-theme` localStorage value so the choice follows the user
  // to a new device; localStorage remains the pre-hydration (no-flash)
  // source and the DB is the tie-breaker on login. See ThemeSync.
  themePreference: text("theme_preference").notNull().default("system"),
  /**
   * Tags this person wants as filter chips in the recipe picker, comma
   * separated. Empty means the default set: their favorites, quick recipes,
   * and whichever tags the household uses most.
   */
  pickerChips: text("picker_chips").notNull().default(""),
  // Opt-in: draw this user's OWN external calendar events alongside the
  // meal grid (see src/lib/calendar/read.ts). Defaults to FALSE on
  // purpose — pulling somebody's calendar onto a shared-household screen
  // without them asking is exactly the kind of surprise worth avoiding,
  // so reading only ever happens because the user turned it on. This flag
  // gates the fetch itself, not just the rendering.
  showCalendarOverlay: integer("show_calendar_overlay", { mode: "boolean" })
    .notNull()
    .default(false),
  // Whether each day on the plan shows what it adds up to in calories (see
  // src/lib/planGrid.ts). On unless they turn it off: it only ever repeats
  // numbers the household's own recipes carry, but not everyone wants them
  // beside every dinner.
  showPlanNutrition: integer("show_plan_nutrition", { mode: "boolean" })
    .notNull()
    .default(true),
  // The units this person reads recipes and shopping lists in: "original" (as
  // each recipe has them), "metric" or "imperial" (src/lib/unitSystem.ts).
  units: text("units").notNull().default("original"),
  createdAt: integer("created_at", { mode: "timestamp" })
    .notNull()
    .$defaultFn(() => new Date()),
}, (table) => ({
  // Members of one household: the admin page, the plan's user picker.
  household: index("users_household_idx").on(table.householdId),
}));

export const recipes = sqliteTable("recipes", {
  id: text("id").primaryKey(),
  // Owning household. Denormalised rather than reached through the owner:
  // recipe queries start here, and a join is a scope you can forget.
  householdId: text("household_id").references(() => households.id, {
    onDelete: "cascade",
  }),
  name: text("name").notNull(),
  ingredients: text("ingredients").notNull(),
  instructions: text("instructions").notNull(),
  prepTimeMinutes: integer("prep_time_minutes"),
  cookTimeMinutes: integer("cook_time_minutes"),
  servings: integer("servings"),
  // Nutrition, PER SERVING, typed in or read from a recipe site's structured
  // data on import. Stored rather than computed: Pickl has no food database
  // to compute it from, and a number the source published is better than a
  // guess. All optional; most recipes will have none.
  caloriesPerServing: integer("calories_per_serving"),
  proteinGrams: integer("protein_grams"),
  carbsGrams: integer("carbs_grams"),
  fatGrams: integer("fat_grams"),
  sourceUrl: text("source_url"),
  notes: text("notes"),
  // 'shared' (in the household pool, admin-managed) | 'private' (owned by one user)
  visibility: text("visibility").notNull().default("shared"),
  // Set only when visibility = 'private'; the owning user.
  ownerUserId: text("owner_user_id").references(() => users.id, {
    onDelete: "cascade",
  }),
  // Comma-separated subset of breakfast/lunch/dinner/any. "any" makes the
  // recipe eligible for every meal slot.
  mealType: text("meal_type").notNull().default("any"),
  createdByUserId: text("created_by_user_id").references(() => users.id),
  createdAt: integer("created_at", { mode: "timestamp" })
    .notNull()
    .$defaultFn(() => new Date()),
}, (table) => ({
  // Every recipe read starts with "this household", then shared-or-mine.
  // Without it each list, search, count and spin scanned the whole table.
  householdVisibility: index("recipes_household_visibility_idx").on(table.householdId, table.visibility),
  // Private recipes are looked up by owner, and deleting a user cascades here.
  owner: index("recipes_owner_idx").on(table.ownerUserId),
}));

/**
 * The household's tag vocabulary — one row per distinct tag name.
 *
 * Replaces the old comma-separated `recipes.tags` column. A real table is
 * what lets a tag exist before (or without) any recipe using it, be renamed
 * in one place, and be counted without scanning every recipe's text.
 *
 * `nameKey` is `name` lower-cased and whitespace-collapsed, and it carries
 * the UNIQUE constraint rather than `name` itself: tag names are compared
 * case-INSENSITIVELY ("Quick" and "quick" are the same tag) while the
 * capitalisation the user typed is preserved for display. Doing it with a
 * stored column rather than a `UNIQUE(lower(name))` expression index keeps
 * the constraint something drizzle-kit can generate and diff.
 *
 * Tags are NOT owned by a user and carry no visibility of their own. What a
 * user may see or change follows entirely from the recipes a tag is on —
 * see src/lib/tags.ts.
 */
export const tags = sqliteTable(
  "tags",
  {
    id: text("id").primaryKey(),
    householdId: text("household_id").references(() => households.id, {
      onDelete: "cascade",
    }),
    // As typed, for display.
    name: text("name").notNull(),
  // normalizeTagKey(name) — the case-insensitive identity of the tag.
  // Unique per HOUSEHOLD, not globally: two families must each be able to own
  // a tag called "Quick". The table-level index below carries that; a column
  // -level .unique() here would silently make the first household to coin a
  // word the only one allowed to use it.
  nameKey: text("name_key").notNull(),
  createdByUserId: text("created_by_user_id").references(() => users.id),
  createdAt: integer("created_at", { mode: "timestamp" })
    .notNull()
    .$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => ({
    householdNameKey: unique().on(table.householdId, table.nameKey),
  })
);

/**
 * The recipe↔tag join. Cascades both ways: deleting a recipe drops its
 * associations, and deleting a tag drops them too — a tag deletion never
 * touches the recipes themselves, only which tags they carry.
 */
export const recipeTags = sqliteTable(
  "recipe_tags",
  {
    recipeId: text("recipe_id")
      .notNull()
      .references(() => recipes.id, { onDelete: "cascade" }),
    tagId: text("tag_id")
      .notNull()
      .references(() => tags.id, { onDelete: "cascade" }),
  },
  (table) => ({
    recipeTagPair: unique().on(table.recipeId, table.tagId),
    // The unique index leads with recipe; filtering and counting BY tag (the
    // filter sidebar, "Recipes tagged X", deleting a tag) needs its own.
    tag: index("recipe_tags_tag_idx").on(table.tagId),
  })
);

/**
 * A person's starred recipes.
 *
 * Per person, not per household. Your favorites are your own: a household
 * list would let one member unstar another's favorite, and spinning
 * "favorites only" would mean nothing in particular to whoever pressed it.
 * So a spin filtered to favorites uses the stars of the person spinning.
 *
 * No household_id, following recipe_tags: this is a join table between two
 * rows that are already household-scoped, and every read goes through
 * `recipes` with the household predicate. A copy of the household here would
 * be a second answer to a question the recipe already answers.
 *
 * Cascades from both sides, so deleting a recipe or an account leaves no
 * stars pointing at nothing.
 */
export const recipeFavorites = sqliteTable(
  "recipe_favorites",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    recipeId: text("recipe_id")
      .notNull()
      .references(() => recipes.id, { onDelete: "cascade" }),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => ({
    userRecipePair: unique().on(table.userId, table.recipeId),
    // Deleting a recipe cascades to its stars.
    recipe: index("recipe_favorites_recipe_idx").on(table.recipeId),
  })
);

/**
 * A recipe's photos, the first one by `position` being its cover.
 *
 * The bytes live here, in the database, rather than as files beside it: the
 * database file is the whole of Pickl's state, and backing it up has always
 * meant copying one file. Photos in a folder would make that two things to
 * back up, and leave files behind whenever a recipe went without its photos.
 * Here they cascade away with the recipe.
 *
 * A table of their own, never a column on `recipes`, so no list, search or
 * plan query can drag image bytes along with a row. Only the photo route
 * reads `data`; everything else selects the other columns.
 *
 * No household_id, following recipe_tags: every read goes through `recipes`
 * and its household predicate.
 *
 * Photos are never changed in place, only added and removed, so an id names
 * the same bytes forever and the photo route can let browsers cache it as
 * immutable.
 */
export const recipeImages = sqliteTable(
  "recipe_images",
  {
    id: text("id").primaryKey(),
    recipeId: text("recipe_id")
      .notNull()
      .references(() => recipes.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    // image/jpeg, image/png or image/webp, decided from the bytes; see
    // src/lib/imageFile.ts.
    contentType: text("content_type").notNull(),
    width: integer("width").notNull(),
    height: integer("height").notNull(),
    byteSize: integer("byte_size").notNull(),
    // Hex SHA-256 of `data`: the ETag, and how a re-import recognises a photo
    // the recipe already has.
    sha256: text("sha256").notNull(),
    data: blob("data", { mode: "buffer" }).notNull(),
    /**
     * A small copy (about 320 px on its long edge) for tiles, the picker and
     * the plan grid, which would otherwise each pull a 1600 px photo to draw a
     * 48 px square. Made in the browser when the photo is added, as the full
     * size one is, since the server has no image library to make it with.
     * Null for photos added before thumbnails existed; those fall back to the
     * full image.
     */
    thumb: blob("thumb", { mode: "buffer" }),
    thumbContentType: text("thumb_content_type"),
    createdByUserId: text("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => ({
    recipePosition: index("recipe_images_recipe_idx").on(table.recipeId, table.position),
  })
);

export const planEntries = sqliteTable(
  "plan_entries",
  {
    id: text("id").primaryKey(),
    householdId: text("household_id").references(() => households.id, {
      onDelete: "cascade",
    }),
    date: text("date").notNull(),
    // 'shared' (household calendar) | 'private' (one user's own calendar)
    scope: text("scope").notNull().default("shared"),
    // Scoping key: for scope='private' this is the owning user's id
    // (required). For scope='shared' this is the empty string — kept
    // non-null (rather than NULL) so the unique index below actually
    // enforces "one entry per date+meal" for the shared calendar (SQLite
    // treats NULLs as distinct in unique indexes, which would otherwise
    // allow duplicate shared rows for the same date/meal).
    userId: text("user_id").notNull().default(""),
    mealType: text("meal_type").notNull().default("dinner"),
    // Cascade rather than set-null. With one recipe per slot, blanking the
    // recipe left a visible "Empty jar" where a meal used to be, which was the
    // right signal. With several per slot, a null row is just an invisible
    // blank alongside the recipes that are still there, so a deleted recipe
    // should take its row with it.
    recipeId: text("recipe_id").references(() => recipes.id, {
      onDelete: "cascade",
    }),
    // Display order within a slot. Without it the main and the dessert would
    // swap places on any query whose row order is not guaranteed, which SQLite
    // does not promise without an ORDER BY.
    position: integer("position").notNull().default(0),
    /**
     * The repeating-meal rule that placed this recipe here, if one did. Kept
     * while the recipe stays in the slot: editing or deleting the rule takes
     * back only the meals it still owns, never one a person chose. Set null
     * when the rule is deleted, so past meals stay as history.
     */
    recurringId: text("recurring_id").references(() => recurringMeals.id, {
      onDelete: "set null",
    }),
    /**
     * A slot that holds words instead of a recipe: "Eating out", "At
     * Grandma's", "Leftovers". Such a row has `recipeId` null and this set;
     * a recipe row never has it set. At most one per slot, kept so by
     * setPlanEntry rather than an index, since the unique index below cannot
     * see rows whose recipeId is null.
     *
     * A note row counts as the slot being planned: Weekly Picks leaves it
     * alone, and nothing about it reaches the shopping list.
     */
    note: text("note"),
    // Who last created/edited this entry (always populated, for audit —
    // distinct from `userId` above, which is the *ownership/scoping* key).
    createdByUserId: text("created_by_user_id").references(() => users.id),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => ({
    // One row per RECIPE in a slot, not one row per slot. A dinner can hold a
    // main and a dessert, or two mains for households cooking around an
    // intolerance.
    //
    // The old index was on (date, scope, userId, mealType) — one recipe per
    // slot, enforced in the database. Widening it by recipeId keeps the useful
    // half of that guarantee (the same recipe cannot be added to one slot
    // twice) while allowing several different ones.
    //
    // recipeId is nullable and SQLite treats NULLs as distinct, so this does
    // not constrain rows whose recipe has been deleted. Those are removed
    // outright now rather than left as blanks — see the cascade on recipeId.
    dateScopeUserMealRecipe: unique().on(
      table.date,
      table.scope,
      table.userId,
      table.mealType,
      table.recipeId
    ),
    // A week of one household's plan: every /plan, shopping list and spin.
    householdDate: index("plan_entries_household_date_idx").on(table.householdId, table.date),
    // "When was this last cooked", and the cascade when a recipe is deleted —
    // which otherwise scanned every plan entry for each recipe removed.
    recipeDate: index("plan_entries_recipe_date_idx").on(table.recipeId, table.date),
  })
);

/**
 * Repeating meals: "Pizza on Fridays", "pancakes every other Sunday".
 *
 * A rule belongs to one calendar, like a plan entry: the household's
 * (scope "shared", userId "") or one person's private plan. It names either a
 * recipe or a tag to rotate through, and it is written into plan_entries a few
 * weeks ahead (src/lib/recurring.ts), so everything that reads the plan — the
 * grid, the shopping list, the calendar feed, Weekly Picks — sees it with no
 * changes of its own.
 *
 * `filledThrough` is how far ahead the rule has been written. A date is only
 * ever considered once, so a meal deleted from the plan stays deleted rather
 * than coming back on the next pass.
 */
export const recurringMeals = sqliteTable(
  "recurring_meals",
  {
    id: text("id").primaryKey(),
    householdId: text("household_id")
      .notNull()
      .references(() => households.id, { onDelete: "cascade" }),
    scope: text("scope").notNull().default("shared"),
    userId: text("user_id").notNull().default(""),
    /** 0 = Sunday … 6 = Saturday, matching the plan's Sunday-start week. */
    weekday: integer("weekday").notNull(),
    mealType: text("meal_type").notNull().default("dinner"),
    /** A fixed recipe. Null when the rule rotates a tag, or its recipe was deleted. */
    recipeId: text("recipe_id").references(() => recipes.id, { onDelete: "set null" }),
    /** A tag to rotate through, by name, when there is no fixed recipe. */
    tag: text("tag"),
    /** 1 = every week, 2 = every other week, … counted from startDate's week. */
    everyWeeks: integer("every_weeks").notNull().default(1),
    startDate: text("start_date").notNull(),
    endDate: text("end_date"),
    enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
    filledThrough: text("filled_through"),
    createdByUserId: text("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => ({
    calendar: index("recurring_meals_calendar_idx").on(
      table.householdId,
      table.scope,
      table.userId
    ),
  })
);

export type RecurringMeal = typeof recurringMeals.$inferSelect;

export const shoppingListStatus = sqliteTable(
  "shopping_list_status",
  {
    id: text("id").primaryKey(),
    householdId: text("household_id").references(() => households.id, {
      onDelete: "cascade",
    }),
    // 'shared' (household calendar) | 'private' (one user's own calendar)
    scope: text("scope").notNull().default("shared"),
    // Scoping key: same convention as plan_entries.userId — the owning
    // user's id for scope='private', empty string (not NULL) for 'shared'.
    userId: text("user_id").notNull().default(""),
    date: text("date").notNull(),
    mealType: text("meal_type").notNull(),
    // Which recipe in the slot this line belongs to. Added because the key
    // below used to stop at (date, mealType, ingredientText): once a dinner can
    // hold two recipes that both use onions, they collided on one row, and
    // ticking onions off for the main silently ticked it off for the dessert.
    //
    // Nullable so rows written before this column existed keep working; they
    // behave as they always did, one shared line per ingredient.
    recipeId: text("recipe_id").references(() => recipes.id, {
      onDelete: "cascade",
    }),
    ingredientText: text("ingredient_text").notNull(),
    onHand: integer("on_hand", { mode: "boolean" }).notNull().default(false),
    updatedAt: integer("updated_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
    updatedByUserId: text("updated_by_user_id").references(() => users.id),
  },
  (table) => ({
    scopeUserDateMealRecipeIngredient: unique().on(
      table.scope,
      table.userId,
      table.date,
      table.mealType,
      table.recipeId,
      table.ingredientText
    ),
  })
);

/**
 * Things to buy that no planned recipe asked for — milk, bin bags — added by
 * hand or from Home Assistant. They belong to a week (its Sunday) and to one
 * calendar, like the recipe lines beside them, so a household list and a
 * private one never share extras.
 */
export const shoppingListItems = sqliteTable(
  "shopping_list_items",
  {
    id: text("id").primaryKey(),
    householdId: text("household_id")
      .notNull()
      .references(() => households.id, { onDelete: "cascade" }),
    scope: text("scope").notNull().default("shared"),
    // Same convention as plan_entries.userId: '' for shared, owner for private.
    userId: text("user_id").notNull().default(""),
    // The Sunday that starts the week this item belongs to.
    week: text("week").notNull(),
    text: text("text").notNull(),
    onHand: integer("on_hand", { mode: "boolean" }).notNull().default(false),
    createdByUserId: text("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => ({
    calendarWeek: index("shopping_list_items_calendar_week_idx").on(
      table.householdId,
      table.scope,
      table.userId,
      table.week
    ),
  })
);

export type ShoppingListItem = typeof shoppingListItems.$inferSelect;

export const API_TOKEN_SCOPES = ["read", "write", "feed", "assistant"] as const;
export type ApiTokenScope = (typeof API_TOKEN_SCOPES)[number];

/**
 * Personal API tokens, for Home Assistant and anything like it.
 *
 * A token acts as the user who made it, with exactly their permissions, so it
 * can never do more than that person could in the browser. Only a SHA-256 of
 * it is kept — like the emailed tokens — so the database alone cannot be used
 * to call the API.
 *
 * Scopes: `read` sees, `write` also changes the plan and shopping list, and
 * `feed` opens only the calendar feed. A feed key travels in a URL (Home
 * Assistant's Remote Calendar takes nothing else), where it can end up in
 * logs, so it is good for nothing beyond that feed.
 *
 * `assistant` opens only /api/mcp, the endpoint for conversation agents. It
 * can read, and it can suggest meals that a person then accepts in Pickl; the
 * plan itself it never changes. The one thing it writes directly is the
 * shopping list, and only by adding to it ("we're out of milk"): an addition
 * is visible, harmless and undone with one tap, where a meal changed behind
 * someone's back is none of those. It may travel in a URL for the same reason
 * as a feed key: Home Assistant's MCP client sends no custom headers.
 */
export const apiTokens = sqliteTable(
  "api_tokens",
  {
    id: text("id").primaryKey(),
    householdId: text("household_id")
      .notNull()
      .references(() => households.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    // The last four characters, so the list can tell two tokens apart.
    hint: text("hint").notNull(),
    scope: text("scope").notNull(),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
    lastUsedAt: integer("last_used_at", { mode: "timestamp" }),
    expiresAt: integer("expires_at", { mode: "timestamp" }),
  },
  (table) => ({
    user: index("api_tokens_user_idx").on(table.userId),
  })
);

export type ApiToken = typeof apiTokens.$inferSelect;

// Fixed id for the (only ever one) SMTP settings row — see appSettings
// below. Upserts always target this id, which keeps the table a singleton
// without needing a separate "is there already a row?" check.
export const SMTP_SETTINGS_ID = "smtp";

// Fixed id for the row saying who may sign up; see src/lib/signupSettings.ts.
export const SIGNUP_SETTINGS_ID = "signup";

// Generic-ish app settings table: SMTP config, and whether sign-up is open.
// Each logical settings group is a singleton row identified by a fixed,
// well-known id (see SMTP_SETTINGS_ID) rather than one row per app — this
// keeps the "there's only ever one of these" invariant enforceable via a
// plain primary-key upsert instead of extra application-level locking.
export const appSettings = sqliteTable("app_settings", {
  id: text("id").primaryKey(),
  smtpHost: text("smtp_host"),
  smtpPort: integer("smtp_port"),
  smtpUser: text("smtp_user"),
  // AES-256-GCM ciphertext (iv:authTag:ciphertext, hex-encoded) — see
  // src/lib/crypto.ts. Never the plaintext password.
  smtpPassEncrypted: text("smtp_pass_encrypted"),
  smtpFrom: text("smtp_from"),
  // On the SIGNUP_SETTINGS_ID row only. Off by default, so sign-up stays open
  // on a deployment that has never chosen.
  signupsClosed: integer("signups_closed", { mode: "boolean" }).notNull().default(false),
  updatedAt: integer("updated_at", { mode: "timestamp" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedByUserId: text("updated_by_user_id").references(() => users.id),
});

export const CALENDAR_PROVIDERS = ["google", "caldav"] as const;
export type CalendarProviderName = (typeof CALENDAR_PROVIDERS)[number];

// Fixed id for the (only ever one) Google OAuth client settings row.
// Deliberately a SEPARATE singleton table from `app_settings` rather than
// extra columns on it: app_settings' only row id is literally 'smtp' and
// every column on it is SMTP-specific, so overloading it would muddle two
// unrelated settings groups. Same singleton pattern, different table.
export const GOOGLE_OAUTH_SETTINGS_ID = "google";

/**
 * Deployment plumbing for per-user Google Calendar OAuth: the OAuth
 * **client** credentials, registered once by an admin in Google Cloud.
 *
 * This is the ONLY calendar configuration an admin owns. There is
 * deliberately no app-owned or admin-owned calendar *connection* — each
 * user connects their own Google account (see calendarAccounts) and picks
 * their own target calendars (see calendarTargets), and no admin has any
 * path to read or operate those.
 */
export const googleOauthSettings = sqliteTable("google_oauth_settings", {
  id: text("id").primaryKey(),
  clientId: text("client_id"),
  // AES-256-GCM ciphertext (iv:authTag:ciphertext, hex) — see
  // src/lib/crypto.ts. Never returned to any client, in any form.
  clientSecretEncrypted: text("client_secret_encrypted"),
  enabled: integer("enabled", { mode: "boolean" }).notNull().default(false),
  updatedAt: integer("updated_at", { mode: "timestamp" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedByUserId: text("updated_by_user_id").references(() => users.id),
});

/**
 * One row per user per provider: the Google account that user authorized.
 *
 * The refresh token is the long-lived credential; access tokens are minted
 * from it on demand and never stored. Rows are owned by exactly one user
 * and are only ever reachable through the session's own user id — there is
 * no admin override anywhere in the codebase, by design.
 */
export const calendarAccounts = sqliteTable(
  "calendar_accounts",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    // 'google' | 'caldav'. UNIQUE(userId, provider) below means a user can
    // hold one of each at once.
    provider: text("provider").notNull().default("google"),
    // --- google ---
    // AES-256-GCM ciphertext of the OAuth refresh token.
    refreshTokenEncrypted: text("refresh_token_encrypted"),
    // The Google account's email address, used purely as a human label so
    // the user can tell which account they connected.
    accountEmail: text("account_email"),
    // Space-separated OAuth scopes actually granted.
    scopes: text("scopes").notNull().default(""),
    // --- caldav ---
    // Kept in their own columns rather than overloaded onto the Google
    // ones: a refresh token and a server password are different secrets
    // with different lifecycles, and a column named for one holding the
    // other is exactly the kind of thing that later gets logged by
    // accident.
    //
    // The URL is stored as the user typed it (validated https-only and
    // SSRF-screened first — see src/lib/calendar/caldavUrl.ts) and never
    // contains credentials; embedded userinfo is rejected at save time.
    caldavServerUrl: text("caldav_server_url"),
    caldavUsername: text("caldav_username"),
    // AES-256-GCM ciphertext of the app-specific password. Never returned
    // by any endpoint, in any form — the API exposes only a
    // `hasPassword` boolean.
    caldavPasswordEncrypted: text("caldav_password_encrypted"),
    // Calendar-home collection discovered at connect time, cached so the
    // calendar picker doesn't repeat the full RFC 6764 walk every load.
    caldavHomeUrl: text("caldav_home_url"),
    // Set when Google rejects the refresh token (the user revoked access,
    // or the OAuth consent screen is still in "Testing" so Google expired
    // it after ~7 days). Drives the UI's "Reconnect your Google account"
    // state — a silently dead sync is worse than no sync at all.
    lastError: text("last_error"),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => ({
    userProvider: unique().on(table.userId, table.provider),
  })
);

/**
 * Where one user mirrors one plan. A user can have at most two: the
 * household ('shared') plan and their own ('private') plan.
 *
 * `userId` is denormalized from the parent account on purpose: every
 * authorization check and the shared-plan fan-out query key off it, which
 * makes both a direct lookup instead of a join through calendar_accounts.
 */
export const calendarTargets = sqliteTable(
  "calendar_targets",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id")
      .notNull()
      .references(() => calendarAccounts.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    // Which plan is mirrored: 'shared' (household) | 'private' (own).
    scope: text("scope").notNull(),
    // The Google calendar id (often an email-like string).
    calendarId: text("calendar_id").notNull(),
    // Its display name at the time it was chosen, for labelling.
    calendarName: text("calendar_name"),
    // When false (the default) pushed events carry only the meal title —
    // no ingredients or instructions leave the app.
    includeDetail: integer("include_detail", { mode: "boolean" })
      .notNull()
      .default(false),
    enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
    lastSyncAt: integer("last_sync_at", { mode: "timestamp" }),
    lastSyncError: text("last_sync_error"),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => ({
    userScope: unique().on(table.userId, table.scope),
  })
);

/**
 * Single-use, short-lived OAuth `state` values.
 *
 * Kept server-side (rather than only in a cookie) so that "already
 * consumed" is a real database fact rather than something we hope the
 * browser honoured. A callback carrying a state that is missing, unknown,
 * expired, already used, or minted for a DIFFERENT user than the current
 * session is rejected outright — that check is the only thing standing
 * between us and an attacker attaching *their* Google account to *your*
 * Pickl user (or vice versa).
 */
export const oauthStates = sqliteTable("oauth_states", {
  // The random state value itself is the primary key.
  state: text("state").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  provider: text("provider").notNull().default("google"),
  createdAt: integer("created_at", { mode: "timestamp" })
    .notNull()
    .$defaultFn(() => new Date()),
  expiresAt: integer("expires_at", { mode: "timestamp" }).notNull(),
  // Stamped the moment the state is redeemed; a second redemption of the
  // same value is rejected.
  usedAt: integer("used_at", { mode: "timestamp" }),
});

/**
 * Idempotency map from a planned recipe to the event we created on the
 * provider, so later pushes update/delete that event instead of creating
 * duplicates. Keyed per TARGET: the same household meal produces one event in
 * each participating user's own calendar.
 *
 * Keyed on the plan entry rather than (date, mealType). It used to be the
 * latter, which was exactly right while a slot held one recipe and silently
 * wrong the moment it could hold two: the second recipe had nowhere to record
 * its event id, so pushing it would collide with the first and one of the two
 * meals would go missing from the external calendar.
 */
export const calendarEventLinks = sqliteTable(
  "calendar_event_links",
  {
    id: text("id").primaryKey(),
    targetId: text("target_id")
      .notNull()
      .references(() => calendarTargets.id, { onDelete: "cascade" }),
    // The planned recipe this event represents. Nullable so rows written
    // before this column existed are still readable; the sync path treats a
    // null as "legacy link" and re-keys it on the next push.
    //
    // SET NULL, not cascade: when a recipe leaves a slot its entry row is
    // deleted first and the calendar push runs afterwards, and that push can
    // only delete the event if the link is still there to find. (The column
    // was first added with no delete rule at all, which made clearing or
    // replacing any slot that had been synced to a calendar fail outright.)
    planEntryId: text("plan_entry_id").references(() => planEntries.id, {
      onDelete: "set null",
    }),
    // Kept alongside planEntryId rather than replaced by it: the delete path
    // needs to know which slot an event belonged to after its entry row is
    // already gone.
    date: text("date").notNull(),
    mealType: text("meal_type").notNull(),
    // The provider's own event id. For CalDAV there is no server-assigned
    // id, so this holds the resource URL we PUT to — which is itself
    // derived from a stable UID (see src/lib/calendar/caldav.ts).
    externalEventId: text("external_event_id").notNull(),
    // The provider's version tag as of our last write, when it issues one
    // (CalDAV ETag). Drives If-Match, so a concurrent edit is detected
    // rather than silently clobbered. Always null for Google.
    etag: text("etag"),
    lastPushedAt: integer("last_pushed_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => ({
    // One event per planned recipe per target. Widened from
    // (targetId, date, mealType), which allowed only one event per slot.
    targetPlanEntry: unique().on(table.targetId, table.planEntryId),
    // Removing a plan entry sets this to null; the index keeps that cheap.
    planEntry: index("calendar_event_links_plan_entry_idx").on(table.planEntryId),
  })
);

/**
 * One row per user: how that user has arranged the /plan dashboard widgets.
 *
 * Keyed by userId as the PRIMARY KEY rather than a surrogate id, which makes
 * "a user has exactly one layout" an invariant of the table instead of
 * something the application has to keep true. Writes are a plain upsert on
 * that key.
 *
 * `layoutJson` holds the serialized DashboardLayout (see
 * src/lib/dashboard/widgets.ts): a version tag, the placed items, and the
 * ids of widgets the user has deliberately taken off the board. It is
 * deliberately opaque to SQL — nothing queries inside it, and every read
 * goes through reconcileLayout(), which is what lets the widget registry
 * change shape without a data migration.
 *
 * There is no scope/userId-pair convention here as there is on plan_entries:
 * a dashboard arrangement belongs to a person, not to a calendar, and the
 * owning user is always taken from the session — never from a request body.
 */
export const dashboardLayouts = sqliteTable("dashboard_layouts", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  layoutJson: text("layout_json").notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const auditLog = sqliteTable("audit_log", {
  id: text("id").primaryKey(),
  /**
   * Owning household, or null for a platform-level event — a household being
   * created, SMTP being reconfigured — which belongs to no family.
   */
  householdId: text("household_id").references(() => households.id, {
    onDelete: "cascade",
  }),
  timestamp: integer("timestamp", { mode: "timestamp" })
    .notNull()
    .$defaultFn(() => new Date()),
  // Who performed the action.
  userId: text("user_id")
    .notNull()
    .references(() => users.id),
  action: text("action").notNull(),
  scope: text("scope"),
  // Whose calendar was affected (for private scope).
  targetUserId: text("target_user_id").references(() => users.id),
  date: text("date"),
  mealType: text("meal_type"),
  oldRecipeId: text("old_recipe_id"),
  newRecipeId: text("new_recipe_id"),
  notes: text("notes"),
}, (table) => ({
  // The audit log only grows. Reports read one household's rows in a date range.
  householdTime: index("audit_log_household_time_idx").on(table.householdId, table.timestamp),
}));

export const recipesRelations = relations(recipes, ({ one, many }) => ({
  createdBy: one(users, {
    fields: [recipes.createdByUserId],
    references: [users.id],
  }),
  owner: one(users, {
    fields: [recipes.ownerUserId],
    references: [users.id],
  }),
  recipeTags: many(recipeTags),
}));

export const tagsRelations = relations(tags, ({ many }) => ({
  recipeTags: many(recipeTags),
}));

export const recipeTagsRelations = relations(recipeTags, ({ one }) => ({
  recipe: one(recipes, {
    fields: [recipeTags.recipeId],
    references: [recipes.id],
  }),
  tag: one(tags, {
    fields: [recipeTags.tagId],
    references: [tags.id],
  }),
}));

export const planEntriesRelations = relations(planEntries, ({ one }) => ({
  recipe: one(recipes, {
    fields: [planEntries.recipeId],
    references: [recipes.id],
  }),
  createdBy: one(users, {
    fields: [planEntries.createdByUserId],
    references: [users.id],
  }),
}));

export const auditLogRelations = relations(auditLog, ({ one }) => ({
  user: one(users, {
    fields: [auditLog.userId],
    references: [users.id],
  }),
  targetUser: one(users, {
    fields: [auditLog.targetUserId],
    references: [users.id],
  }),
  oldRecipe: one(recipes, {
    fields: [auditLog.oldRecipeId],
    references: [recipes.id],
  }),
  newRecipe: one(recipes, {
    fields: [auditLog.newRecipeId],
    references: [recipes.id],
  }),
}));

export const calendarAccountsRelations = relations(
  calendarAccounts,
  ({ one, many }) => ({
    user: one(users, {
      fields: [calendarAccounts.userId],
      references: [users.id],
    }),
    targets: many(calendarTargets),
  })
);

export const calendarTargetsRelations = relations(
  calendarTargets,
  ({ one, many }) => ({
    account: one(calendarAccounts, {
      fields: [calendarTargets.accountId],
      references: [calendarAccounts.id],
    }),
    user: one(users, {
      fields: [calendarTargets.userId],
      references: [users.id],
    }),
    eventLinks: many(calendarEventLinks),
  })
);

export const calendarEventLinksRelations = relations(
  calendarEventLinks,
  ({ one }) => ({
    target: one(calendarTargets, {
      fields: [calendarEventLinks.targetId],
      references: [calendarTargets.id],
    }),
  })
);

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type Recipe = typeof recipes.$inferSelect;
export type Tag = typeof tags.$inferSelect;
export type NewTag = typeof tags.$inferInsert;
export type RecipeTag = typeof recipeTags.$inferSelect;
export type NewRecipeTag = typeof recipeTags.$inferInsert;
export type RecipeImageRow = typeof recipeImages.$inferSelect;

/**
 * A recipe row plus its tag names, in display order. Every read path that
 * used to lean on the old `recipes.tags` text column now takes one of
 * these — see getTagsForRecipes/attachTags in src/lib/tags.ts, which fills
 * them in for a whole list in one query rather than per recipe.
 */
export type RecipeWithTags = Recipe & { tags: string[] };
export type NewRecipe = typeof recipes.$inferInsert;
export type PlanEntry = typeof planEntries.$inferSelect;
export type NewPlanEntry = typeof planEntries.$inferInsert;
export type AuditLogEntry = typeof auditLog.$inferSelect;
export type NewAuditLogEntry = typeof auditLog.$inferInsert;
export type ShoppingListStatus = typeof shoppingListStatus.$inferSelect;
export type NewShoppingListStatus = typeof shoppingListStatus.$inferInsert;
export type AppSettings = typeof appSettings.$inferSelect;
export type NewAppSettings = typeof appSettings.$inferInsert;
export type GoogleOauthSettings = typeof googleOauthSettings.$inferSelect;
export type NewGoogleOauthSettings = typeof googleOauthSettings.$inferInsert;
export type CalendarAccount = typeof calendarAccounts.$inferSelect;
export type NewCalendarAccount = typeof calendarAccounts.$inferInsert;
export type CalendarTarget = typeof calendarTargets.$inferSelect;
export type NewCalendarTarget = typeof calendarTargets.$inferInsert;
export type OauthState = typeof oauthStates.$inferSelect;
export type NewOauthState = typeof oauthStates.$inferInsert;
export type CalendarEventLink = typeof calendarEventLinks.$inferSelect;
export type NewCalendarEventLink = typeof calendarEventLinks.$inferInsert;
export type DashboardLayoutRow = typeof dashboardLayouts.$inferSelect;
export type NewDashboardLayoutRow = typeof dashboardLayouts.$inferInsert;

/**
 * Meals an assistant suggested for a calendar, waiting for a person to accept
 * them. An assistant token cannot write to the plan; this is as far as it
 * gets. Accepting goes through setPlanEntry like any other change.
 *
 * `items` is JSON: [{ date, mealType, recipeId }]. Few, read and written
 * whole, never queried into, so a table of its own would buy nothing.
 */
export const planSuggestions = sqliteTable(
  "plan_suggestions",
  {
    id: text("id").primaryKey(),
    householdId: text("household_id")
      .notNull()
      .references(() => households.id, { onDelete: "cascade" }),
    // The calendar it is for, keyed as in plan_entries: '' for shared.
    scope: text("scope").notNull(),
    userId: text("user_id").notNull().default(""),
    items: text("items").notNull(),
    note: text("note"),
    // 'pending' | 'accepted' | 'dismissed'
    status: text("status").notNull().default("pending"),
    // The token's owner, and the token's name as it was then.
    createdByUserId: text("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    source: text("source").notNull(),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
    resolvedByUserId: text("resolved_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    resolvedAt: integer("resolved_at", { mode: "timestamp" }),
  },
  (table) => ({
    calendarStatus: index("plan_suggestions_calendar_idx").on(
      table.householdId,
      table.scope,
      table.userId,
      table.status
    ),
  })
);

export type PlanSuggestion = typeof planSuggestions.$inferSelect;

/**
 * "We made it": one person's record of cooking a recipe, with an optional
 * rating and note.
 *
 * Per person, like favorites: two people can rate the same dinner
 * differently, and an average of the household's ratings is what the shake
 * leans on (src/lib/cookLog.ts). A rating is 1–5, or null for "cooked it, no
 * opinion".
 *
 * `planEntryId` ties the record to the planned meal it came from, when it came
 * from one, so the plan can show which past meals are already rated and the
 * same person cannot rate one dinner twice. SET NULL rather than cascade: a
 * meal taken off the plan later does not un-cook it. A record logged from the
 * recipe page has no entry, and SQLite treats those NULLs as distinct, so the
 * unique index does not limit them.
 *
 * Readable by anyone who can read the recipe, which is the rule the recipe
 * page and the API both apply before listing these.
 */
export const recipeCooks = sqliteTable(
  "recipe_cooks",
  {
    id: text("id").primaryKey(),
    householdId: text("household_id")
      .notNull()
      .references(() => households.id, { onDelete: "cascade" }),
    recipeId: text("recipe_id")
      .notNull()
      .references(() => recipes.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    planEntryId: text("plan_entry_id").references(() => planEntries.id, {
      onDelete: "set null",
    }),
    /** The day it was cooked, YYYY-MM-DD, in the cook's own time zone. */
    date: text("date").notNull(),
    rating: integer("rating"),
    note: text("note"),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => ({
    userPlanEntry: unique().on(table.userId, table.planEntryId),
    householdRecipe: index("recipe_cooks_household_recipe_idx").on(table.householdId, table.recipeId),
    householdDate: index("recipe_cooks_household_date_idx").on(table.householdId, table.date),
  })
);

export type RecipeCook = typeof recipeCooks.$inferSelect;

/**
 * A saved week: "Normal school week", "Christmas". Applying one writes its
 * meals into a chosen week's empty slots through setPlanEntry, like any other
 * change, so a template is a starting point, never a standing rule — that is
 * what repeating meals are for.
 *
 * Belongs to one calendar, keyed like plan_entries ('' for shared). `items` is
 * JSON: [{ weekday: 0–6, mealType, recipeIds: string[], note: string | null }].
 * Read and written whole, never queried into, as with plan_suggestions.
 * Recipe ids that no longer exist are skipped when the template is applied.
 */
export const planTemplates = sqliteTable(
  "plan_templates",
  {
    id: text("id").primaryKey(),
    householdId: text("household_id")
      .notNull()
      .references(() => households.id, { onDelete: "cascade" }),
    scope: text("scope").notNull().default("shared"),
    userId: text("user_id").notNull().default(""),
    name: text("name").notNull(),
    items: text("items").notNull(),
    createdByUserId: text("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
    updatedAt: integer("updated_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => ({
    calendar: index("plan_templates_calendar_idx").on(table.householdId, table.scope, table.userId),
  })
);

export type PlanTemplate = typeof planTemplates.$inferSelect;

/**
 * Things the household always has — salt, oil, pepper — which the shopping
 * list ticks off on its own wherever a recipe asks for them.
 *
 * Household-wide, for both the household's list and each private one: the
 * salt in the cupboard does not belong to one calendar. `nameKey` is the
 * food key from src/lib/ingredientParse.ts, which is what ingredient lines
 * are matched on.
 */
export const pantryStaples = sqliteTable(
  "pantry_staples",
  {
    id: text("id").primaryKey(),
    householdId: text("household_id")
      .notNull()
      .references(() => households.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    nameKey: text("name_key").notNull(),
    createdByUserId: text("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => ({
    householdNameKey: unique().on(table.householdId, table.nameKey),
  })
);

export type PantryStaple = typeof pantryStaples.$inferSelect;

/**
 * Which aisle a food belongs in, where the household has corrected the
 * built-in guess (src/lib/aisles.ts). Only corrections are stored; a food
 * with no row here uses the guess.
 */
export const shoppingAisles = sqliteTable(
  "shopping_aisles",
  {
    id: text("id").primaryKey(),
    householdId: text("household_id")
      .notNull()
      .references(() => households.id, { onDelete: "cascade" }),
    foodKey: text("food_key").notNull(),
    aisle: text("aisle").notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => ({
    householdFood: unique().on(table.householdId, table.foodKey),
  })
);

/**
 * A public, read-only link to one recipe. Opens only while the household has
 * recipeSharing on.
 *
 * The token is stored as it is, not hashed, unlike every other token here.
 * Those open an account; this opens one recipe, and anyone holding this
 * database already holds the recipe itself, so a hash would protect nothing
 * while costing the owner the ability to copy the link again later. One link
 * per recipe: making a new one replaces it, which is how a leaked link is
 * withdrawn.
 */
export const recipeShareLinks = sqliteTable(
  "recipe_share_links",
  {
    id: text("id").primaryKey(),
    householdId: text("household_id")
      .notNull()
      .references(() => households.id, { onDelete: "cascade" }),
    recipeId: text("recipe_id")
      .notNull()
      .unique()
      .references(() => recipes.id, { onDelete: "cascade" }),
    token: text("token").notNull().unique(),
    createdByUserId: text("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: integer("created_at", { mode: "timestamp" })
      .notNull()
      .$defaultFn(() => new Date()),
  }
);

export type RecipeShareLink = typeof recipeShareLinks.$inferSelect;
