# How it fits together

The dashboard, migrations and the shape of the source tree. Part of
[Pickl](../README.md).

## The /plan dashboard

`/plan` is a **configurable dashboard**: a board of draggable, resizable
widgets whose arrangement is saved per user. The page chrome around it —
the Household / My Private Plan tabs, the week bar and the admin's "viewing
calendar for" picker — is *not* a widget, because those decide what the whole
board is showing and must never be something you can accidentally hide.

The default arrangement is a wide left column for the week itself and a
narrow right column for what you consult while planning it:

```
  Shake the jar  (8 wide) │ Recipe quick look (4 wide)
  Meal plan      (8 wide) │ Shopping list     (4 wide)
  Calendar events        (full width)
```

Shaking sits directly above the grid it fills in. Until someone arranges the
board, those are columns that flow: every widget is as tall as its content and
only the page scrolls. The heights in the registry are where **Edit layout**
starts from. On a board someone has arranged, their sizes are kept, and a
widget smaller than its content scrolls inside.

**Export lives in the Meal plan widget**, in the menu at the right of the
widget's title named after the week on screen (**This week**, **Next week**),
with **Copy last week** and **Saved weeks**. All
of them act on whatever week and scope the grid is showing, so they belong to
it. One consequence worth knowing: hide that widget and that menu goes with
it.

Arranging the board is in a menu of its own, the layout icon at the right of
the Household / My Private Plan tabs, beside Repeating meals: **Edit layout**,
widgets to put back, and **Reset to default layout**.

### Which week

`?week=` holds any day of the week to show, and `requestedWeek()`
(`src/lib/dates.ts`) turns it into that week's Sunday; missing or not a real
date means this week. Links come from `planHref()` (`src/lib/planLinks.ts`),
which leaves the current week out of the address, so a page left open over the
weekend doesn't stay on the old one.

The week bar (`WeekNav.tsx`) is above the board, `/shopping` has one of its
own (`ShoppingDatesNav.tsx`), and the menu carries the week between them.
Tapping the page you are already on comes back to this week. Everything on the
board follows the week on screen, with three differences outside this week:
Weekly Picks fills all seven days, Crunch Time is hidden because it is only
ever about today, and the shopping list shows the whole week, with no switch
for which days. A past week can be read, saved to reuse and exported, not
changed.

### What a day adds up to

`planGrid()` (`src/lib/planGrid.ts`) gives the page and `GET /api/plan` the same
week, with each recipe's nutrition per serving unless the viewer has turned it
off. `DayNutrition.tsx` adds it up in the browser (`src/lib/nutrition.ts`), so
the total follows an edit at once.

- It is one serving of everything planned: the plan doesn't know who eats what.
- **Not known is never counted as none.** A recipe without a figure, or a note,
  makes that total "at least" (a `+`).
- A recipe moved into someone's private stash after it was planned keeps its
  name on the shared plan, and gives no figures.

### Which days a shopping list is for

A shop needn't run Sunday to Saturday, so a list is built for any run of days
(`buildShoppingList()`), and `src/lib/shoppingDates.ts` says which:

- **This week** has a switch, **Today | Next 7 days | This week**, remembered
  per device. The page loads every day it could need, Sunday to the end of the
  next seven days, so switching asks the server for nothing.
- **Dates chosen** on `/shopping` are in the address as `?from=&to=`, which win
  over `?week=`. They are capped at 31 days, and stay on the Shopping page: the
  menu doesn't carry them to the plan, which shows weeks.

What's added by hand is stored with a week, not a day. It shows on any list
that touches its week, and goes under today's week when today is on the list,
otherwise the week of its first day.

### Shopping together, and with no signal

**Live, by asking.** A list on screen asks `GET /api/shopping-list` every 3
seconds whether it has changed (`useShoppingList.ts`), every 15 once nothing has
happened for 5 minutes, and never while the page is hidden. It sends the
`version` it has, a hash of the whole answer, and an unchanged list gets an
empty 204. Hashing the answer means a change counts whoever made it: another
person, an API token, an assistant, an edited recipe. It asks, rather than
holding a connection open, because reverse proxies buffer or cut those, and a
phone losing its signal wouldn't notice.

**One queue for every change.** Ticks, adds and removes go through
`shoppingOutbox.ts`, with or without a signal. Each is laid over the list at
once, kept in `localStorage`, and sent to `POST /api/shopping-list/changes`. It
stays laid over until a copy of the list that was asked for after it was saved
arrives, so an answer already on its way can't flick a tick back.

- Sending one twice does no harm, as a lost reply can't be told from a lost
  request. An added item's id is made in the browser for this reason.
- **The latest change wins, by when it was made**, not when it arrived. Each is
  sent with its age, not a time, because a phone's clock can be wrong. The
  server leaves a row alone if it was changed since (`applyShoppingChanges()`).
- One change that is refused doesn't hold up the others.
- The request names the account that made the changes, and the server refuses it
  if someone else is signed in by then.

**Opening it with no signal.** The service worker (`public/sw.js`) caches no
household data. When `/shopping` can't be fetched, or takes over 6 seconds, it
serves the `/offline` page, which is code only. That page reads the copy this
device kept (`savedShopping.ts`: the last six lists it showed) and draws it with
the same components. Browsers run a service worker only over HTTPS, or on
localhost.

The copies are stored under the account they belong to. They are deleted at
sign-out, when the server says the session is over, when the sign-in page is
shown, and when another account signs in. Changes not yet sent survive a session
that ran out, so the same person can sign in and send them, but not a sign-out
or another account.

### The widgets

| Widget | What it is |
| --- | --- |
| **Meal plan** | The Sunday–Saturday grid, including the "On your calendar" overlay column. Tap a slot to open the picker sheet, which also sets a note instead of a recipe ("Eating out") and has **Move to…** for what is already there; tap a recipe's name to open the recipe. On a desk a recipe can be dragged to another slot from today on. Past days are dimmed and read-only. A meal from today back shows your rating ("★ 4"), or a hollow star to rate it, which a desk shows on hover. An empty slot is a faint "+ Add", also shown on hover at a desk. Columns are resizable — see below. |
| **Shake things up** | 🫙 Weekly Picks and 🥒 Crunch Time, with their animations, and an **Options** line saying what they'll pick ("Dinner · any recipe") that opens the meal checkboxes and the "Only from" filters — favorites and a tag search — as a floating panel at a desk, or in place on a phone. Both picks are weighted by the household's ratings (an average of 1 star is a quarter as likely as an unrated recipe, 5 stars three times as likely), and Weekly Picks never replaces a note or a repeating meal, even when told to replace the week. |
| **Shopping list** | The ingredient checklist for today, the next 7 days or the week, **By meal** or **Combined** by aisle, with download and copy. |
| **Recipe quick look** | The next planned meal — the rest of today, then the coming days — with its cover, tags and ingredients, and its name linking to the recipe. Above it, "How was … last night?" for the latest meal nobody has rated, with Rate and Dismiss. Deliberately compact: it is a glance, not a second `/recipes`. |
| **Calendar events** | The week's external calendar events as a list. Same opt-in and privacy rules as the grid's overlay column (see below). |

The registry that defines them lives in `src/lib/dashboard/widgets.ts`
(ids, titles, default geometry, size minimums) with the id → component map
in `src/components/plan/WidgetFrame.tsx`. Adding or removing a widget is an
edit to those two places and needs no data migration.

Every widget reads one shared state, held in `PlanView` and passed down
through `src/components/plan/PlanContext.tsx`. That is why the grid and the
Calendar events widget never issue two calendar requests, and why the
shopping list still refreshes the moment a shake lands: the widgets are
views over the page's data, not independent fetchers.

### Resizing the meal plan's columns

Drag the divider on any column header to change its width. A drag grows the
column on its left and shrinks the one on its right by the same amount, so the
columns further right stay where they are. Nothing can be dragged below 72px.
The table always fills its widget: a dragged width is kept as a share of the
table, so the columns still fit in a narrower window or while the board is
being arranged.

Double-click a divider — or focus one and press Enter — to put every column
back to its default. The dividers are keyboard operable: Tab to one, then
Left/Right to nudge, Shift for a bigger step.

Widths are saved in `localStorage`, not the database, which is deliberate.
The right column width depends on how wide the window is, so a value synced
from a desktop to a phone would be actively wrong. They are also stored
separately per column set, since turning the calendar overlay on adds a fifth
column and widths chosen for four should not be reinterpreted as widths for
five. A phone has no handles, because the table is an agenda there.

### Add, hide, reorder

**Edit layout** (in the layout menu beside the tabs) shows a bar explaining
what to do, with **Add widget**, **Reset to default** and **Done**, and puts
per-widget controls in each header. **Add widget** offers anything not
currently on the board.

**Hiding a widget deletes nothing.** It removes a view. Meals, ticked
ingredients, recipes and calendar connections are all untouched, and adding
the widget back restores it exactly as it was. The button is labelled
*Hide* rather than *Remove* for that reason.

Drag-and-drop is never the only way to work the board. Every widget's header
carries **↑** and **↓** buttons that swap it with its neighbour in reading
order, so the whole dashboard is operable from the keyboard; each widget is
also a labelled `role="region"` landmark. Dragging (by the title bar) and
resizing (by the bottom-right corner) are conveniences on top, and both work
only while **Edit layout** is open, so a widget can't be moved by accident.

### How layouts persist

One row per user in a `dashboard_layouts` table, keyed by `user_id` as the
primary key, holding the arrangement as JSON. Reads and writes go through
`GET`/`PUT`/`DELETE /api/dashboard/layout`.

**The owner always comes from the session.** No verb on that route reads a
user id from the query string, body or headers — there is no admin view of
somebody else's board and no cross-user read, so passing `?userId=…` simply
returns your own layout. A user who has never rearranged anything has no
row at all and lands on the shipped default arrangement, not an empty
canvas. **Reset to default** deletes the row rather than writing today's
default into it, so a later change to the shipped default still reaches
everyone who never customised theirs.

### Stale layouts never blank the page

Every read runs through `reconcileLayout()`, which is the reason the widget
registry can change shape without touching stored data:

- an item naming a widget that no longer exists is **dropped**;
- a widget added in a later release that the stored layout has never heard
  of is **appended** at the bottom at its default size — unless the user
  removed it on purpose, which is tracked separately in `hidden` so
  "I hid this" and "this didn't exist yet" stay distinguishable;
- nonsense geometry (NaN, negative, wider than the grid, below a widget's
  own minimum) is **clamped**, not rejected;
- unparseable JSON, or no row, falls back to the default layout.

Hiding *every* widget is allowed and shows an explicit empty state with a
reset button — which is a different thing from a blank screen.

### On a phone

Below the `md` breakpoint (768px) the board **stops being a grid**. Widgets
render as a plain stacked list, full width, with nothing draggable — a
12-column drag-and-drop grid at 375px is a way to bury one widget under
another, not a feature. The layout menu is hidden there too; a board is
arranged at a desk.

The Meal plan widget reads as an agenda there: each day a heading ("Thursday
Dec 17"), then its meals as lines, an empty slot as "+ Add lunch", and past
days listing only what was eaten. It is the same table restyled by a media
query, not a second component, so slot editing, drag refusals and the
calendar overlay behave identically.

The order depends on whether you ever arranged the board:

- **On the default arrangement the week comes first**: Meal plan, Shake
  things up, Recipe quick look, Shopping list, Calendar events. Read
  top-to-bottom, the desktop default would put two widgets of controls above
  the week and push the plan below the fold. Each widget's phone position is
  `mobileOrder` in the registry.
- **On a board you arranged**, the reading order of the saved desktop
  geometry, so a board arranged on a laptop reads the same way on your phone.

`phoneReadingOrder()` decides, and `isDefaultArrangement()` compares each item
with its default the way `reconcileLayout()` stores it, minimums applied, so a
default that is clamped on load still counts as the default. The page then
scrolls to today's card.

### One board, drawn once

What you look at is plain HTML and CSS (`DashboardBoard.tsx`), the same from
the server's first paint onwards: columns for the default arrangement, or each
widget placed by `calc()` over the saved geometry for an arranged one. Nothing
is measured and nothing is swapped in later, so each widget mounts, and fetches
what it needs, once. A phone's order comes from a `--pickl-phone-order` custom
property that only a phone's `order` rule reads.

`react-grid-layout` (about 23 kB gzipped) is what drags the boxes about, and it
is downloaded when someone opens **Edit layout**. A phone never fetches it.

### What the plan page sends

The page carries the week, and the ingredients of the recipes in it, but not
the recipe collection. The slot picker fetches that from `/api/plan/recipes`
when a slot is about to be opened (`usePickerRecipes.ts`), so opening the plan
or changing a meal sends the same amount with 100 recipes as with 3,000.


## Metric and imperial

Recipes are stored as they were written and converted on the way to the screen,
so ticks, staples, aisles and the API all go by the recipe's own words.

- `measures.ts` has the numbers: what converts to what, and how far to round.
  `cupWeights.ts` has the grams in a cup of what bakers weigh.
  `recipeAmounts.ts` finds the amounts, temperatures and sizes in a line or a
  step and rewrites only those.
- **Not sure means not changed.** A pint may be British or American, so it
  stays a pint, and grams never become cups.
- Amounts are converted before they're added up (`ingredientCombine.ts`), so
  500 g of flour and a cup of it are one total. As written, they stay "500 g + 1
  cup".
- Each person's choice is `users.units`. A recipe's page can be in others for
  one visit, as `?units=metric`, like its size (`?serves=`).

## Importing a collection

A file is read in the browser and sent to `/api/recipes/import` in parts of
about 2.5 MB (`src/lib/importRun.ts`), rather than uploaded whole. A collection
with photos can be hundreds of megabytes, and the server has no image library:
the browser can shrink each photo and make its thumbnail on the way.

- `importSources.ts` opens the file, going by its contents rather than its
  name, and hands over one recipe at a time. `paprika.ts` turns a Paprika recipe
  into Pickl's shape, reading the zip with `zip.ts`. **Another app's format
  goes beside it** and needs nothing on the server.
- The server takes only Pickl's own shape, and checks every recipe with the
  schema a typed one goes through (`recipeImport.ts`).
- **Nothing remembers how far an import got.** Recipes already in the jar are
  skipped, so the same file again does the rest. A recipe is recognised by its
  source URL, or without one by its name and its ingredients or method. Later
  parts name the URLs that earlier ones added, so that two recipes from one page
  both arrive.
- The parts of one import share an id, which keeps it to one line in the audit
  log (`importAudit.ts`).


## Requests, failures and messages

Browser code calls the API through `apiFetch()` (`src/lib/apiFetch.ts`). A
request that never reached the server comes back as an ordinary failed response
with a readable message, not as an exception, so one `if (!res.ok)` covers a
refusal and a lost connection alike. `errorFrom()` reads the message out.

Results that have no place of their own on the page go to `showToast()`
(`src/lib/toast.ts`), which is drawn over whatever is on screen, open sheets
included.

`src/proxy.ts` runs ahead of pages and API routes. It refuses a write that the
browser says came from another origin (`src/lib/requestGuards.ts`), and gives
each page a Content-Security-Policy with a fresh script nonce. An inline
`<script>` needs that nonce or the browser won't run it. The bulk recipe import
is left out of the proxy, because Next holds at most 10 MB of a request body
for one and an import may be 100 MB; that route makes the origin check itself.


## How migrations work

Schema is defined in `src/db/schema.ts`. Running `npm run db:generate`
(via drizzle-kit) produces SQL migration files under `./drizzle`, which are
committed to the repo.

Migrations are applied in two places, both idempotent:

1. **Automatically at runtime** — `src/db/index.ts` is the single shared
   database module. The first time it's imported in a given process, it
   opens the SQLite file (creating the `./data` directory if needed) and
   runs any pending migrations from `./drizzle` before handing back the
   Drizzle client. This means a fresh `npm run dev` or a fresh container
   start always has an up-to-date schema without a manual step. If one fails,
   the database is left as it was and Pickl stops answering with the reason in
   its log, rather than running new code against old tables.
2. **Explicitly via a script** — `npm run db:migrate` (`scripts/migrate.mjs`)
   does the same thing standalone, and is what the Docker image runs before
   starting the server (`scripts/start.js` runs the migration script, then
   starts `server.js`).

To change the schema: edit `src/db/schema.ts`, run `npm run db:generate`,
commit the new file(s) under `./drizzle`, and redeploy — migrations apply
automatically on the next startup.

A generated migration is DDL only. When a change needs **data** carried
across, the backfill is hand-appended to the generated `.sql` so it runs in
the same automatic path as everything else — see `0002_*.sql` (the
`is_global_admin` backfill) and `0011_*.sql`, which splits the old
comma-separated `recipes.tags` column into the `tags` / `recipe_tags`
tables before `0012_*.sql` drops the column.


## Project structure

```
src/
  app/                     App Router pages & API routes
    (app)/                 Authenticated pages (plan, recipes, admin, reports) — protected via a server layout
    api/                   Route handlers (auth, recipes, plan, export, admin, reports)
    login/, signup/        Public auth pages
  proxy.ts                 Runs before pages and API routes: origin check, page CSP
  components/               React (mostly client) components: forms, navbar, plan view, shopping
                              list panel, theme toggle, admin table, reports view
    ui/                      The shared pieces every screen is built from: Sheet (a bottom sheet
                              on a phone, a dialog at a desk), ListRow, Chip
    plan/                    The dashboard: widgets, PlanContext, the slot picker sheet
    auth/                    The sign-in and sign-up forms
    nav/                     Sidebar, bottom bar and account menu
    shopping/                The list's two views, its rows, and keeping it live
    offline/                 What shows when the server can't be reached
    recipes/                 Recipe tiles and table, filters, the bulk confirmation, photos
  db/                        Drizzle schema + the shared DB client/migration runner
  lib/                       Auth config, validators, mail (SMTP, DB settings + env fallback),
                              crypto.ts (AES-256-GCM encrypt/decrypt for the stored SMTP
                              password), date helpers (Sunday-start week math), plan/shake logic,
                              planGrid.ts + nutrition.ts (the week as the grid shows it, what a
                              day adds up to),
                              shoppingList.ts (ingredient aggregation + on-hand status),
                              shoppingDates.ts (which days a list covers),
                              shoppingChanges.ts + shoppingOutbox.ts + savedShopping.ts (changes
                              to a list, the queue that sends them, the device's own copy),
                              ingredientParse.ts (quantity, unit and food from a line),
                              recipeAmounts.ts + measures.ts + cupWeights.ts (a recipe's text
                              scaled and in someone's units), ingredientCombine.ts +
                              shoppingCombine.ts + aisles.ts (adding up; the Combined view),
                              importRun.ts + importSources.ts + paprika.ts + zip.ts (importing a
                              file, in the browser), recipeImport.ts (and on the server),
                              cookLog.ts (cooks and ratings, the shake's rating weights),
                              recipeSchemaOrg.ts (reading a recipe from a web page),
                              permissions.ts (role/scope checks), tags.ts + tagNames.ts (tag
                              vocabulary, lookups and the permission-scoped tag edits),
                              planContext.ts (per-request
                              scope+userId resolution), audit.ts (audit_log writer), reports.ts,
                              recipeQuery.ts (the Recipes page's search/filter/sort/paging, in SQL),
                              viewerToday.ts (today in the viewer's own time zone),
                              favorites.ts, pickerChips.ts,
                              twoFactor.ts + totp.ts + qr.ts (two-factor sign-in),
                              loginLimits.ts (how many wrong guesses, and whose),
                              nameOrder.ts (the one alphabetical order)
  test/                      The throwaway database the tests run against
  types/                     Ambient type augmentation (NextAuth session)
scripts/                    migrate.mjs (migration runner), start.js (container entrypoint), seed.ts,
                              reset-two-factor.mjs (for someone who lost their phone and codes)
drizzle/                    Generated SQL migrations (drizzle-kit)
```


## Tests

`npm test` runs every `*.test.ts` under `src/` with Node's own test runner, in
a few seconds and with nothing to set up. They cover what is easy to get subtly
wrong: ingredient parsing, shopping totals, changes to a list made offline,
imports, repeating meals, the shake, sign-in limits, two-factor codes, the origin check
and failed migrations. A test that needs a database imports
`src/test/database.ts` first, which gives that file a migrated one of its own
in a temporary folder. They run on every push (`.github/workflows/checks.yml`).
