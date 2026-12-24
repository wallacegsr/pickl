# Changelog

All notable changes to this project are documented here.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

The version shown at the foot of the sidebar is the one in `package.json`. When
it changes, the Android shell's `versionName` in `android/app/build.gradle.kts`
changes with it — the two must never disagree about what is running.

## [Unreleased]

## [2.11.1] - 2026-12-23

### Fixed

- On a device set to reduce motion, the lines of **Meals over time** on Past
  Preserves stopped partway up, so they read lower than the real numbers.
- When Google ends a calendar connection, Pickl now says it needs
  reconnecting, on the plan and under Preferences → Calendars, where a button
  does it. It used to show only an error.

### Security

- **Next.js 16.4.6 → 16.5.2**, fixing eight published advisories, and
  **nodemailer 10.6.1 → 10.6.7**, fixing four. Pickl wasn't exposed to them:
  it doesn't use the affected parts of Next.js, sends no attachments, and
  refuses malformed addresses.
- chart.js, google-auth-library and lucide-react are updated too.

## [2.11.0] - 2026-12-23

### Added

- **Planning other weeks.** Arrows above the plan step to the next or previous
  week, a tap on the dates opens a calendar, and **This week** comes back. Next
  week can be filled by hand, with Weekly Picks, or from the week before.
  - The shopping list follows to the week you're planning and has the same
    arrows. Items you add by hand stay with their week.
  - **Move to…** reaches the weeks on either side.
  - Past weeks can be looked back on, exported, and saved to use again.
- **Shopping for the days you choose.** The list's switch now has **Next 7
  days** between **Today** and the week, for a shop that doesn't fall on a
  Sunday, and remembers your choice on each device.
  - For any other dates, tap the dates on the Shopping page: up to 31 days,
    and the arrows then step by as many days as you chose.
  - Copying and downloading take the same days. On a list longer than a week,
    Combined says which Monday it means ("Mon 28").
- **Shopping together.** What one person ticks, adds or removes shows on
  everyone else's list within a few seconds, so two people can split a shop.
- **Shopping with no signal.** The list keeps working when Pickl can't be
  reached, and opens from cold too. A note says how old the list is. Changes
  are kept on the device and sent when the connection is back; if two people
  changed the same item, the later change wins.
  - Opening it from cold needs HTTPS, and needs the list to have been opened on
    that device before. Over plain `http://`, a list that is already open
    carries on.
  - The device keeps a copy of the lists it has shown, and nothing else.
    Signing out deletes it, and so does someone else signing in.
- **Moving from Paprika.** Import → From a file takes a Paprika export
  (`.paprikarecipes`), whole collections included.
  - Photos come along, and categories become tags, or the meal if that's what
    they name. Times, servings, nutrition and source go in their own fields.
  - What Pickl has no field for, such as difficulty, a rating or "serves 4 to
    6", goes in the recipe's notes.
  - It shows progress, can be stopped, and picks up where it left off if you
    import the same file again.
- **Each day's nutrition on the plan.** Under the date is what the day adds up
  to for one person, with one serving of each meal. Tap it for protein, carbs
  and fat, and what each meal adds.
  - "1,115+ kcal" means at least that much: something planned has no nutrition,
    or is a note such as "Eating out". A day with no figures shows nothing.
  - Anyone can turn it off for themselves under Preferences → Appearance.
- **Metric or imperial.** **Units**, beside a recipe's ingredients, shows any
  recipe in grams and °C, or in ounces, cups and °F: the ingredients, and the
  oven temperatures, amounts and tin sizes in its method.
  - Cups of flour, sugar, butter and other baking basics become grams, and cups
    of anything you pour become millilitres. Other cups stay, with the
    millilitres beside them: "2 cups (480 ml) spinach".
  - Amounts are rounded the way cookbooks print them, so a pound is 450 g and
    350°F is 180°C. Where a recipe gives its own figure, that's the one used.
  - Choose your units for every recipe under Preferences → Appearance. The
    shopping list follows, and adds up cups of flour from one recipe with grams
    from another.
  - Recipes stay as they were written, for editing, exports and the API.
- **Two-factor sign-in**, under Preferences → Password & security: a code from
  any authenticator app after your password, and ten recovery codes for a lost
  phone. If someone loses both, whoever runs the server can turn it off for
  them with `scripts/reset-two-factor.mjs` (see `docs/setup.md`).
- **Closing sign-up.** The first admin can turn off **Anyone can sign up**
  under Back of House → Households. Invites still work.
- Pages that are missing or fail say so inside Pickl, with a way back or a
  **Try again**, in place of a plain black page.
- Messages about something that worked or didn't appear over whatever you're
  looking at, open sheets included.
- Every page has its own browser title.
- Tests for ingredient parsing, shopping totals, repeating meals, the shake,
  sign-in limits, two-factor codes and migrations: `npm test`, also run on
  every push.

### Changed

- **The plan opens faster and sends far less.** With 3,000 recipes the page
  went from 1009 KB to 112 KB before compression. The recipes come when a slot
  is about to be opened.
- **Widgets move only while Edit layout is open.** Dragging a title bar used to
  move one at any time. A board nobody has arranged now flows in columns, each
  widget as tall as its content, with no scrolling inside the page. Boards you
  have arranged keep your places and sizes.
- The plan's columns always fit the table. Dragged widths are kept as
  proportions, so Dinner is no longer cut off in a narrower window.
- Recipe tiles use the small copy of a photo. Dense screens were loading the
  full one for every tile.
- Past Preserves runs a report when you open it or change a filter; the **Run
  report** button is gone.
- On a phone, the recipe list's filters are in one sheet, so recipes start
  higher up the page. Tags look the same everywhere.
- The menu marks the page you tapped straight away, before it has loaded.
- Weekly Picks says so when there is nothing left to fill.
- **Importing a file has no size limit.** It used to stop at 500 recipes or
  100 MB, so a large jar's own export couldn't go back in. Imported photos get
  their small copies straight away, so tiles load quickly.
- An import skips recipes with no source link when the jar has one with the
  same name and the same ingredients or method. It used to add them again.
- An import no longer skips a recipe because it's in someone else's Secret
  Stash, where you couldn't find it.
- A line of the ingredients that ends in a colon ("Sauce:") is shown as a
  heading, and stays off the shopping list.
- The shopping list and calendar events write dates the way you do ("Dec 27"),
  like the plan.
- A total on the shopping list is in cups when there's a cup measure for it:
  "½ cup olive oil", not "8 tbsp".

### Fixed

- **Links in verification and change-of-email messages** led to `0.0.0.0` when
  Pickl ran in Docker. They go to `APP_BASE_URL` now.
- **Wrong passwords typed by a stranger no longer lock you out.** Eight wrong
  guesses from anywhere used to block the right password for 15 minutes.
  Guesses are now counted by who is making them, too.
- **A lost connection no longer looks like success, or freezes the page.** A
  shopping tick that couldn't be saved is kept and sent later, a slot that
  fails to save can be closed or tried again, and errors from a shake show on
  screen.
- A shake or a slot change saves completely or not at all.
- Adding a photo to a recipe works when Pickl is opened over plain `http://`.
- Signing out with no connection says that it couldn't, and the No connection
  page opens the page you wanted by itself once Pickl can be reached.
- Changing server in the Android app clears what the old server's pages had
  stored on the phone, as well as signing out.
- Two recipes from the same page, such as a cake and its icing, both come in
  from a file. The second was skipped.
- Pasted times such as "1 1/2 hours" and "30 min to 1 hour" are read correctly.
- **Scaling a recipe changes the whole amount.** "½ cup (1 stick) butter"
  doubled left the 1 stick, "1 cup plus 2 tbsp" the 2 tbsp, and "1-1/2 cups"
  was read as 1. The shopping list's totals had the same mistakes.
- Doubling "1 bay leaf" or "1 large head of lettuce" gives "2 bay leaves" and
  "2 large heads of lettuce".
- A recipe's page no longer scrolls sideways in a narrower window, and its
  ingredients have more room there.
- Sheets on a phone sit on the bottom edge of the screen. There was a gap
  under them, and a short one hung from the top.
- Outside Docker, a failed database update stops Pickl with the reason in its
  log. It used to carry on with the old tables.

### Security

- Pages carry a Content-Security-Policy that lets only Pickl's own scripts run.
- Pickl refuses changes sent from another site, including another app on the
  same domain. If saving says the request "came from a different address", set
  `APP_BASE_URL` to the address you open Pickl at, or have your reverse proxy
  forward the original `Host`.
- Sign-up answers the same whether or not an address has an account, and emails
  its owner instead.

## [2.10.6] - 2026-12-18

### Fixed

- Reading a recipe from a page's microdata no longer builds a regular
  expression from the page's tag names, and its 200,000-character bound now
  holds on pages with an unclosed element, so large pages read faster.

## [2.10.5] - 2026-12-17

### Added

- Releases carry a signed Android APK, `app-release.apk`, which also
  installs through Obtainium. The signing certificate's fingerprint is in
  `docs/setup.md`.
- `fastlane/metadata/android/` holds the app-store listing (descriptions,
  icon, screenshots, changelogs), and `docs/android-app-stores.md` describes
  what an F-Droid or IzzyOnDroid listing needs.

### Changed

- The README is shorter, with links to set up Pickl and download the Android
  app at the top. Setup moved to `docs/setup.md` and the full feature tour to
  `docs/features.md`. The screenshots show the Fresh & Crisp scheme.

### Fixed

- Outline buttons are soft fills with no border in every colour scheme, and
  lettered in that scheme's colour. Outside Jar & Brine they had kept their
  borders, and their text was Jar & Brine's green.

## [2.10.4] - 2026-12-17

### Changed

- Sheets, such as a calendar event's details or the slot picker, close with
  a round ✕ in the top-left corner instead of the word Cancel.

### Fixed

- Shake things up's Options line said "favourites" beside the "My
  favorites" checkbox. It is "favorites" everywhere now.

## [2.10.3] - 2026-12-17

### Fixed

- Events from your calendar on the plan were drawn on the wrong day when the
  server's clock is on another time zone than yours, as it usually is in a
  container: a 5:30 PM Thursday event in California showed on Friday, while
  its details said Thursday. Events now go on their day where you are.

- Meals pushed to Google Calendar or a CalDAV calendar were timed in the
  server's time zone, so a 6 PM dinner could land at 10 AM. They use the
  household's time zone now, like the calendar feed. Meals already in your
  calendar move when their slot next changes, or straight away with **Sync
  now** under Preferences → Calendars.

## [2.10.2] - 2026-12-17

### Fixed

- With the sidebar collapsed, the account menu was cut to the sidebar's
  width, so User Settings, Back of House and the theme switch showed as a
  few letters and could not be clicked. The menu now opens in full over the
  page.

## [2.10.1] - 2026-12-17

### Fixed

- The Android app builds again. A comment in its manifest broke the 2.10.0
  build, so 2.10.0 has no APK; this release carries 2.10.0's changes to the
  app (share a recipe page to Pickl to import it).

## [2.10.0] - 2026-12-17

### Added

- **Import a recipe from a link.** Paste a recipe page's address under
  **Import → From a link** and Pickl reads the recipe the page publishes for
  search engines: name, times, servings, ingredients, steps, tags, nutrition
  and its photo. You check the draft and save it as with a pasted recipe, and
  Pickl says if the household already has a recipe from that address.
  - **Share to Pickl.** On Android, share a page from the browser to the Pickl
    app; with Pickl installed as a web app, it appears in the share sheet too.
    Either way the page opens as an import. A shared link survives signing in.
  - The server fetches only public web addresses, with a size and time limit,
    and each person may import a limited number of links in ten minutes.

- **Nutrition per serving.** Calories, protein, carbs and fat, all optional,
  on the recipe form and the recipe page, and in `/api/v1/recipes/{id}`.

- **Scaling.** The recipe page has a **Serves** control, with ×½ and ×2, that
  rescales the ingredients ("1½ onions", "750g chicken thighs"). The amount
  is kept in the address (`?serves=6`), so a scaled recipe can be shared. A
  pinch stays a pinch.

- **Cook mode.** **Start cooking** shows the method one step at a time in large
  type, with Previous and Next (or the arrow keys), the ingredients a tap
  away, and the screen kept on. **Keep screen on** does the same on the normal
  page. `?cook=1` opens it directly.
  - **Timers.** A step that says "simmer for 20 minutes" gets a **Start 20 min**
    button. Several can run at once in a tray, and they chime and vibrate when
    done.
  - **The Cook tab.** On a phone the bottom bar's **Cook** opens whatever is
    planned next, in cook mode. Tags moves to a button on the Recipes page.

- **Ratings and a cook log.** **We made it** records a cook with 1–5 stars and
  a note. Each person rates a planned meal once.
  - Past meals on the plan offer "How was it?", or show your stars. Recipe
    quick look asks about the latest meal nobody has rated, with Rate and
    Dismiss.
  - The recipe page shows the average and everyone's cooks, notes included.
  - 🥒 Crunch Time and 🫙 Weekly Picks favour what the household rated well:
    an average of 1 star is a quarter as likely as an unrated recipe, 5 stars
    three times as likely.
  - Past Preserves has a **Ratings** tab: best rated, least liked, most
    cooked and recent notes, with CSV exports of the summary and of every
    cook.

- **Notes instead of a recipe.** A slot can say "Eating out", "Leftovers",
  "Takeaway", "Skip" or anything you type. A note shows on the plan, in the
  iCal feed, in calendar sync, through the API and to assistants. Weekly Picks
  never replaces one.

- **Moving meals.** Drag a recipe to another slot on a desk, or use **Move
  to…** in the slot picker. A meal moves onto an empty slot or alongside other
  recipes, but not onto a note.

- **Copy last week and saved weeks.** **Copy last week** fills this week's
  empty slots from last week's, notes included. **Saved weeks** keeps a week
  under a name ("School week") to apply to any later week. Both fill only
  empty slots from today on, and skip deleted recipes.

- **A combined shopping list.** **Combined** adds up the same ingredient
  across recipes ("2 onions" and "1 onion, sliced" become "3 onions", big
  metric sums turn into kg and l) and sorts the list by aisle. Each line shows
  which meals need it. **By meal** is the list as before.
  - **Aisles.** Pickl guesses each food's aisle. **Move to aisle…** corrects it
    for the household, from then on.
  - **Always in the cupboard.** Mark a staple such as salt or olive oil and it
    stays off the list, under "Already in the cupboard", for every recipe that
    uses it. Manage them under the list.
  - Download and copy follow the view, and `/api/v1/shopping-list` gains
    `staple` on each item and a `combined` list.

- **Assistants can add to the shopping list.** A new `add_to_shopping_list`
  tool adds things straight to the week's list ("we're out of milk"). It only
  adds; the plan stays suggest-only. Each addition is in the audit log.

- **Public recipe links.** A household admin can turn on recipe sharing in
  Back of House. Then **Share** on a recipe makes a read-only link that works
  without an account: ingredients, method, notes and photos, but not who made
  it, ratings or anything else in Pickl. A link can be replaced or stopped at
  any time. It doesn't open while sharing is off or the household is
  suspended, and the page asks search engines not to index it.

- **Recipe thumbnails.** Covers show as small thumbnails on recipe tiles, in
  the list, in the slot picker and in Recipe quick look. Pickl makes them in
  the browser when a photo is added; photos added before this get one the next
  time their recipe's edit form is opened.

### Changed

- **A quieter look throughout.** At a desk the green top bar is gone: the
  logo heads the sidebar and your account sits at its foot. Each screen has
  one solid button for its main action; the rest are soft-filled. Toggles
  such as Today / Full Week are segmented controls, tabs are underlined, and
  secondary actions live in "⋯" menus.

- **The plan reads as meals, not a spreadsheet.** Lines between days only;
  today has a green edge instead of the yellow row; days read "WED / Dec 16".
  An empty slot shows "+ Add" on hover, and a rating shows as "★ 4" or a
  hollow star to rate. Shake things up is one line, with its filters in an
  **Options** panel. Copy last week, Saved weeks and the exports moved from
  the footer to a **This week** menu in the Meal plan header; Edit layout
  and Reset to default moved to a layout menu beside the tabs. On a phone
  the week is an agenda: a heading per day, then its meals.

- **The recipe jar** shows tiles with a large cover (or a tinted initial),
  time and servings, and up to two tags. Edit, Copy and Delete are in each
  tile's ⋯; checkboxes for bulk actions appear after **Select**. Search is
  wider, and Export moved behind ⋯ beside Import.

- **The recipe page** opens on a large cover with the other photos along its
  edge. Start cooking is the main button; Share and Copy are behind ⋯. The
  times in the method ("5 minutes") are the timer buttons and count down in
  place, and servings are set once, above the ingredients.

- **The shopping list** has one add field at the top, rows you tick by
  tapping the text, a quiet second line saying what each is for, and an
  Export menu. Ticked items move to a **Crossed off** section.

- New recipe photo thumbnails are 640px instead of 320px, so tiles are sharp
  on high-density screens without loading the full photo.

- **The week comes first on a phone.** On the default arrangement the stacked
  dashboard now reads Meal plan, Shake things up, Recipe quick look, Shopping
  list, Calendar events, and the page opens on today. A board you arranged
  keeps your order. Shake things up shows its two buttons up front, with the
  filters behind an **Options** line that says what is chosen.

- **Dates read the way you write them.** The plan and the slot picker show
  "Dec 13" or "13 Dec", from your browser's language, instead of 2026-12-13,
  and Past Preserves shows "Dec 13, 2026". CSV exports keep 2026-12-13.

- **The recipe page at a desk** puts the ingredients in a column beside the
  method, kept in view while you scroll.

- The audit log filter lists the new actions.

- The Android build attaches the signed APK to its release with the runner's
  own `gh` instead of a third-party action, so the job that holds the signing
  keystore runs one less outside action.

### Fixed

- Going to another page scrolled smoothly up to the top of it instead of
  starting there.

- In dark mode, a slot in today's row of the plan holding two recipes showed
  them as dark boxes of dark text. On a phone, today's day heading and meal
  labels were just as hard to read.

## [2.9.0] - 2026-12-05

### Added

- **Assistants.** A voice or chat assistant can now look things up in Pickl and
  suggest meals, through an MCP server at `/api/mcp`. It works with Home
  Assistant's Assist and whatever model is behind it, Claude, and other MCP
  clients.
  - A new **Assistant (MCP)** token opens `/api/mcp` and nothing else. Pickl
    shows it as a link, since Home Assistant can't send headers. A Bearer header
    works too.
  - Four tools: find recipes (ranked by how many ingredients on hand they use,
    as in "I have chicken thighs, potatoes and bell peppers"), get a recipe,
    get the plan with what's still empty, and suggest meals.
  - Suggestions don't change the plan. They wait on the plan page for someone
    who may edit it to accept all or some of them, or turn them down. A
    suggestion for a day that has a meal says what it would replace.
  - The audit log records each suggestion, each one turned down, and each meal
    accepted, as the person who accepted it.

- **Repeating meals.** A night that is always the same, such as Pizza Friday or
  pancakes every other Sunday, is set up once under **Repeating meals** on the
  plan page, for the household plan or a private one.
  - A rule plans one recipe, or takes turns through every recipe with a tag,
    starting with the one planned longest ago.
  - It can repeat every week or every 2, 3 or 4 weeks, with an optional start
    and end date. It can be paused, edited or deleted.
  - Rules are written into the plan four weeks ahead, and further when you look
    further ahead, so the shopping list, the iCal feed, Google Calendar and the
    API see them like any other meal. A 🔁 mark shows them on the plan.
  - A rule fills a day only when nothing is planned there yet for that meal.
    Weekly Picks works around it, even when told to replace the week. Any single
    week can still be changed or removed by hand, and a removed week stays
    removed.
  - Editing or deleting a rule takes back its meals from tomorrow on, except
    weeks someone changed by hand. Today's meal and earlier ones are kept.
  - The audit log records each rule change and each meal a rule places.
  - In the API, planned meals carry `repeating: true` when a rule placed them.

## [2.8.0] - 2026-12-03

### Added

- **Recipe photos.** A recipe can have up to 12 photos. The first is its
  cover, shown at the top of the recipe page, and the rest are a strip that
  opens into a full-screen viewer. They are added, reordered and removed in
  the recipe form, and saved with the recipe.
  - Photos are resized to 1600 px in the browser before upload.
  - The server works out the type from the file's own bytes, so only JPEG,
    PNG and WebP are accepted. It strips camera and location metadata,
    keeping only the orientation. Each photo is limited to 3 MB and 4096 px.
  - Photos are stored in the database, in their own table, so a backup of
    `app.db` includes them and recipe lists never read them.
  - Photos follow the recipe's visibility: a Secret Stash recipe's photos are
    as private as the recipe. Copying a recipe between the jar and the stash
    copies its photos.
  - In the Android app, "Add photos" opens the system picker, and on a phone
    "Take a photo" opens the camera app. Pickl itself does not ask for the
    camera permission.
- **Export with photos** ("Export all, with photos" in the export menu) embeds
  each recipe's photos in the JSON. Importing such a file brings them along.
  A recipe that is already there and has no photos yet gets them; one that has
  photos keeps them. The import page now reads a chosen file without pasting
  it into the text box, so large files work. Imports are capped at 100 MB.
- The API's `GET /api/v1/recipes/{id}` lists a recipe's photos, and
  `GET /api/v1/recipes/{id}/images/{imageId}` returns each one.

### Security

- cross-spawn 7.1.2, fixing command injection through batch-file arguments
  on Windows (CVE-2026-137199). It only reached Pickl through ESLint, a
  development tool that is not in the container image, and nothing passes it
  untrusted arguments, so no deployment was exposed.

### Changed

- A recipe's notes now sit at the top of its page, under the title, instead
  of after the method. On a scraped recipe they hold the description, the
  calories per serving and the source site's rating.
- The palette contrast check reads its settings from a map of the
  stylesheet's assignments instead of building a regular expression from each
  name, so every pattern in it is a literal. Its results are unchanged.

## [2.7.4] - 2026-11-17

### Changed

- **State that follows a prop is adjusted during render, not in an effect.**
  The plan grid, shopping list, slot picker, recipe list, tag manager, tag
  pickers and bulk-action confirmation used to reset or prune their state one
  frame after new data arrived, which the React Compiler lint flagged 20 times.
  They now use the "adjust state when a prop changes" pattern, so a stale view
  never paints. Effects that read browser-only state after mount (stored
  layout, sidebar, cooking progress, the Android shell, calendar fetches) stay,
  each with a one-line reason, and `react-hooks/set-state-in-effect` is back to
  an error. No behaviour change.
- Android: Android Gradle Plugin 9.5.1 and Gradle 9.9.1.
- `npm run lint` skips `.claude/`, so build output left in an agent worktree
  is not linted as if it were source.

## [2.7.3] - 2026-11-17

### Security

- **Stored secrets insist on a full-length authentication tag.** The SMTP
  password and calendar credentials are encrypted with AES-GCM, but decryption
  accepted a tag cut down to as little as 4 bytes, a weaker check that a stored
  value had not been tampered with. Values are now refused unless the tag is
  the full 16 bytes and the IV the expected length. Everything already stored
  was written that way, so nothing needs re-entering.
- **Every GitHub Action is pinned to a commit**, not a tag that its owner
  could move. Checkouts no longer leave the workflow's token in `.git/config`,
  and the APK built for a release tag no longer restores the Gradle cache that
  earlier runs wrote.
- **Dependabot waits 7 days before proposing a new version**, so a hijacked
  release that is pulled within days never reaches a PR. Security updates are
  not delayed.
- An API failure is logged with the request path as an argument rather than
  part of the format string, so a `%s` in a path cannot garble the log.

### Changed

- **The container image has a `HEALTHCHECK`**, so `docker run` and any
  orchestrator see its health, not only Compose. It and the Compose check now
  probe `/api/health`, which answers without rendering the login page.
- Next.js 16.4.6, better-sqlite3 13.2, Bootstrap 5.3.9, and patch updates to
  google-auth-library, lucide-react, nodemailer and sass.

## [2.7.2] - 2026-11-08

### Security

- **The Android app no longer copies its sign-in to a new phone.** Since
  Android 12, a phone-to-phone transfer ignores `allowBackup="false"`, so the
  WebView's session cookie and the server address moved across with
  everything else. The app now declares data-extraction rules that exclude
  everything, from cloud backups and device transfers alike.

### Changed

- **The Android app builds with Android Gradle Plugin 9, Kotlin 2.4 and
  Gradle 9.8**, and its AndroidX and Material libraries are up to date. It
  compiles against API 37 and targets Android 16 (API 36).
- **The Android app draws edge to edge**, as Android 15 and later require.
  The status and navigation bars stay Pickl green above and below the web
  app. The keyboard still pushes the page up rather than covering the field
  being typed in.
- **CI builds the APK with the Gradle version the project names**, rather
  than whichever one the runner image ships.

## [2.7.1] - 2026-11-08

### Security

- **Login and sign-up limits can no longer be dodged with a made-up address.**
  The per-address limits read the first `X-Forwarded-For` entry, which the
  client writes, so sending a different invented address with each attempt
  never ran into them. They now read the address the reverse proxy itself
  added, from the right. A new optional `TRUSTED_PROXY_HOPS` setting covers
  deployments with more than one proxy; see
  [docs/deployment.md](docs/deployment.md).
- **Temporary passwords for new users come from a cryptographic random
  source.** The Add user dialog used `Math.random`, which is not fit for
  making credentials.
- **The container image no longer includes npm or corepack.** Nothing runs
  them once the image is built, and their bundled packages were showing up in
  image vulnerability scans.
- **A denial-of-service advisory in minimatch** (GHSA-g3hv-75wg-m249),
  reached through the lint tooling, is fixed by moving it to 11.0.5.
  `npm audit` is clean again.

### Changed

- Next.js 16.4.5, along with patch updates to google-auth-library,
  ical-generator, lucide-react, nodemailer and sass.
- Dependabot no longer proposes `@types/node` majors; they follow the Node
  major the Docker image runs, like Node itself.

## [2.7.0] - 2026-10-28

### Added

- **A JSON API for Home Assistant and similar tools**, under `/api/v1`.
  - **Reads:** today's meals, the week (including how many slots are still
    unplanned), recipe search and detail, and the shopping list.
  - **Changes:** deciding today's meal and filling the week, the same as
    Crunch Time and Weekly Picks, and ticking shopping items off.
  - **Calendar feed:** an iCalendar feed of the plan for Home Assistant's
    Remote Calendar or any calendar app.
  - See [docs/api.md](docs/api.md), with example Home Assistant configuration.
- **Personal API tokens**, under Preferences → API tokens.
  - Three kinds: read only, read and change, or calendar feed only.
  - Optional expiry; shown once, then stored only as a hash.
  - A token acts as its owner and can do nothing they couldn't.
  - Changes made through one are audited as `via API token "…"`.
- **Household API switch and time zone**, under Back of House → Household.
  - API access is off until a household admin turns it on. Turning it off
    stops every token at once.
  - The time zone sets what "today" means to the API and the times in the feed.
- **Your own shopping-list items.** Add things no recipe calls for (milk, bin
  bags) to the week's list. They tick off like the rest and are included in
  the copy and download.

## [2.6.1] - 2026-10-26

### Security

- **CalDAV server addresses can no longer reach internal networks through an
  IPv6 form.** The guard refused `169.254.169.254` and private ranges, but
  `[::ffff:169.254.169.254]` (the same address, IPv4-mapped) got through,
  as did NAT64, 6to4 and Teredo forms and a few reserved IPv6 ranges. IPv6
  addresses are now parsed, and any IPv4 address inside one is judged by the
  IPv4 rules.
- **Invite, verification and email-change links are stored as hashes**, as
  password-reset links already were, so a copy of the database is no longer
  enough to accept a pending invite. Links sent before upgrading stop working;
  send them again.
- **Names and addresses in emails are escaped.** An admin's display name went
  into the invite email's HTML as written.
- **zod 3 → 4** fixes a high-severity advisory: validating an oversized
  collection could exhaust memory. The development-only esbuild advisory
  under drizzle-kit is also resolved, so `npm audit` is clean, dev
  dependencies included.

### Changed

- **Dependencies updated**: Next.js 16.4.3, better-sqlite3 13 (prebuilt
  binaries for most platforms), bcryptjs 3 (new hashes use `$2b$`; existing
  ones still verify), ical-generator 11, and the latest minor releases of the
  rest. `uuid` is removed — nothing used it.
- **Dependabot skips majors that need a deliberate move**: Node for the Docker
  image, TypeScript 7 and ESLint 10.
- **CI runs lint** alongside the type and palette checks, so ESLint errors fail
  a pull request. Warnings are reported but do not.

## [2.6.0] - 2026-10-21

### Added

- **Dependabot** checks npm packages, GitHub Actions, the Docker base image
  and the Android wrapper every week, grouping minor and patch updates into
  one pull request each.

### Changed

- **Next.js 16** (16.4.2) and React 19.3. Builds now use Turbopack, which
  needed Bootstrap's Sass folder on the load path; nothing else changed for
  the app.
- **`npm run lint` runs ESLint directly** with a flat `eslint.config.mjs`, as
  `next lint` is gone in Next 16. The new React Compiler rules found a render
  that wrote to a ref (now done in an effect); their warnings about setting
  state inside effects are shown but do not fail lint yet.

### Security

- **The Docker image runs Node 24, not Node 20.** Node 20 reached end of life
  in April 2026 and has had no security fixes since; 24 is the long-term
  support line until April 2028. CI runs on 24 too, so it checks what ships.
- **Next.js 15.5.26 → 16.4.2**, which includes the fixes for two
  cache-poisoning advisories in static and ISR pages.
- **nodemailer 9 → 10.1.7**, fixing five advisories: denial of service in its
  address parser, SMTP credentials leaking between transports through a
  shared DNS cache, and malformed recipients.
- **sharp and source-map-js** pinned to patched versions (a librsvg flaw and an
  event-loop denial of service). Production dependencies audit clean again.
- **GitHub Actions moved to their Node 24 releases** (setup-node, setup-java,
  upload-artifact, setup-gradle, action-gh-release); the Node 20 versions are
  deprecated by GitHub.

## [2.5.0] - 2026-09-23

### Added

- **Forgot password.** The login page's "Forgot password?" link now works:
  enter your email and Pickl sends a link to choose a new password. The link
  works once and for one hour, and using it signs out every device on the
  account. The page answers the same way whether or not the address has an
  account, so it can't be used to find out who is registered. Needs working
  mail; without SMTP the link is written to the server log.

### Security

- **Next.js 14 → 15.5.26 and React 18 → 19.** Clears every published Next.js
  advisory, including the high-severity Server Component denial-of-service
  issues that only Next 15.5.24+ fixes. Server responses got faster on the way
  (the Recipes page 90 → 33 ms, the Shopping List 92 → 16 ms on a
  1,500-recipe household); shared JavaScript grew 87 → 103 KB, which is React 19.
- **drizzle-orm 0.36 → 0.45.3** and **drizzle-kit 0.28 → 0.31**, fixing an
  identifier-escaping advisory. Existing migrations and snapshots are
  unchanged.
- **postcss** pinned to the patched 8.5 line under Next. Production
  dependencies now audit clean.
- **Changing your password signs out your other devices.** Preferences
  already said it would; until now they stayed signed in. The device you
  change it on stays signed in.
- **Reset links are stored hashed**, so a copy of the database can't be used
  to reset anyone's password.

## [2.4.1] - 2026-09-23

### Security

- **Only the platform operator can change deployment-wide settings.** The
  SMTP settings, the SMTP test email and the Google OAuth client were guarded
  by *household* admin, so on a deployment with several households any
  household's admin could read or replace them — redirecting every
  household's verification and invite mail, or the OAuth client every
  user's calendar authorises. The admin page already hid these tabs; the API
  now refuses too.
- **Deactivating or deleting an account ends its session.** The session
  refresh re-read the role but not whether the account was still active, so a
  deactivated person stayed signed in until their token expired (up to 30
  days). They are now signed out on their next request.
- **Login is throttled.** Eight wrong passwords for one address, or thirty
  from one client, lock that out for fifteen minutes. Sign-up, resending a
  verification email, and accepting an invite are limited per client too.
  A wrong address now takes as long as a wrong password, so timing no longer
  reveals which emails have accounts.
- **Exports can't carry spreadsheet formulas.** A CSV field starting with
  `=`, `+`, `-` or `@` is defused, so a recipe named like a formula stays
  text when an export is opened in Excel or Sheets.
- **Editing someone else's private recipe answers "not found"**, as reading it
  does, instead of confirming the id exists.
- **Recipe text has limits** (20,000 characters of ingredients, 50,000 of
  method, 10,000 of notes), so one request can't store megabytes in a row every
  page reads.
- **Baseline security headers** on every response: no framing (clickjacking),
  no MIME sniffing, a stricter referrer policy, and no `X-Powered-By`.
- **Next's image optimiser is switched off.** Pickl never used it, but the
  endpoint existed and carries critical advisories on Next 14.
- **nodemailer 8 → 9.1.1**, fixing its five published advisories.

### Changed

- **The plan page is about a third lighter.** Each recipe is sent to the
  browser once, not once per meal it suits, and without its ingredient list
  unless it's planned this week. The recipe picker asks the server for
  ingredient matches instead. On real recipes, whose ingredient lists run to a
  kilobyte or more, the saving is much larger than on test data.
- **Database indexes** on the paths every page takes: recipes by household,
  tags by tag, plan entries by household and date and by recipe, the audit log
  by household and time, and the foreign keys that cascade on delete. Adds one
  migration, which only creates indexes.
- **The README is a page, not a manual.** It now shows the current design in
  fresh screenshots and says what Pickl does in a screenful; the deep
  reference moved to `docs/calendars.md`, `docs/deployment.md` and
  `docs/architecture.md`.

### Fixed

- A household tag called "Quick" no longer appears twice in the recipe
  picker, once as the built-in filter and once as itself.

## [2.4.0] - 2026-09-18

### Added

- **A calmer recipe picker.** Choosing what goes in a meal slot is now a
  sheet: one search box (the Name/Tag/Ingredients tickboxes are gone),
  filter chips for favorites, quick and your tags, and rows you tap to add or
  remove. Before you type it suggests your favorites and things you have not
  cooked lately, each row showing when it was last cooked and how long it
  takes. Tags read as a quiet grey line rather than a row of coloured pills.
- **Choose your own picker chips**, under Preferences → Appearance: the
  household's most-used tags by default, or up to eight tags of your own.

### Changed

- **Back of House and Past Preserves match the rest.** Admin panels lost
  their cards and their badges became plain words (Suspended keeps a colour,
  since it is a state); report and admin tables have quiet uppercase headers
  and hairline rules; and on a phone the report filters sit in a sheet behind
  a Filters button instead of filling the screen above the report.
- **The rest of the app follows the same rules.** A recipe page leads with
  its name and one line of facts, with tags and source as links. Planned
  meals in the week grid share one quiet surface instead of three rotating
  colours (desserts keep their tint and cake glyph). Settings panels dropped
  the card around them and the title that repeated the tab. Import results
  read as rows rather than a table.
- **The bulk confirmation and the recipe filters are sheets too.** The
  confirmation now says each thing once — the title names the action, the
  button carries the count, the body explains the consequence — and the phone
  filter drawer became a bottom sheet whose button shows how many recipes the
  filters leave.
- **The same calm layout beyond the picker.** The Tags page's "Recipes…"
  dialog and a calendar event's details are now the same sheet, recipe tiles
  carry one quiet line (meal, time, servings, tags) instead of rows of
  coloured pills, and the Recipes page has a single search box — it already
  searched names, tags and ingredients together.

## [2.3.0] - 2026-09-14

### Added

- **Recipes in the planner open their recipe page.** Click a recipe's name
  in a slot; click anywhere else in the slot to choose recipes as before.
- **Search for several things at once.** Separate terms with commas or
  semicolons and a recipe has to match all of them: "chicken thighs, orzo"
  finds recipes with both. Works on the Recipes page and in the planner's
  recipe picker.
- **A page for each recipe, for cooking from.** Click a recipe tile (or its
  name in the list view) to open it: meal types and tags, times, servings and
  source, ingredients, the method as numbered steps, and notes. Tick
  ingredients off as they go in and tap the step you are on; that is kept for
  this browser tab only, and "Start over" clears it. Edit and Copy are there
  when you are allowed to use them.
- **Recipe quick look links to the recipe.** Its name opens the recipe page.
- **Click a calendar event for its details.** Events from your own calendar,
  on the plan grid and in the Calendar events widget, open a window with when
  it is, where (with a map link), its notes, and a link to open it in Google
  Calendar. Only you see them, and like the titles they are fetched with the
  page and never stored. Notes are shown as plain text, with web addresses as
  links.
- **Export all, or export what you found.** Export on the Recipes page is now
  a menu: "Export all recipes" takes everything you can see, and "Export N
  matching" takes whatever the current tab, search and filters find, on every
  page rather than only the one on screen.
- **Show all recipes at once.** A "Show 50 / 100 / 250 / all" choice beside
  the sort, and a "Show all" button next to "Show more" on tiles. The choice
  sticks while you change filters.
- **Filter the Tags page.** Type to narrow the list, or switch on Unused only
  to find tags nothing carries. Select All and bulk delete follow the filter,
  so a selection never includes a tag you have filtered out of view.
- **Filters on the Recipes page.** A sidebar (a drawer on phones) narrows the
  jar by meal type, tags, your favorites, and "ready in 30 minutes or less",
  each showing how many recipes it would leave. Ticking two tags offers All or
  Any.
- **Sort recipes** by name, newest, recently planned, not planned lately, or
  most planned. The list view gains a "Last planned" column.
- **Select all matching.** Select a page, then widen to every recipe the
  search and filters find, across all pages, for copying, tagging or deleting.
  The confirmation still shows exactly what will happen before anything does.

### Changed

- **Days that have passed are read-only on the planner.** They are dimmed,
  their slots no longer open for editing, and the server refuses changes to
  them, so reports reflect what was actually planned. Their recipes still
  open. Crunch Time and Weekly Picks already only touch today onward.
- **Recipe quick look shows the next planned meal**, not only tonight's
  dinner: the rest of today, then the coming days of the week, skipping empty
  slots. A meal counts as past at 10:30 (breakfast), 3pm (lunch) and 9pm
  (dinner), by your device's clock. Its search box is gone; searching the jar
  is what the Recipes page is for.
- **Choosing tags to shake from is a search box now**, not a button for every
  tag. Focus it for the most-used tags, or type to find one; chosen tags
  become chips you can remove, and each shows how many recipes for the ticked
  meals carry it. Arrow keys and Enter work, and Backspace removes the last.
- **The Recipes page loads one page at a time.** Searching, filtering, sorting
  and paging now happen on the server, 50 recipes at a time, so a jar of
  thousands opens as fast as a jar of ten. The list view pages; tiles offer
  "Show more". Search, filters, sort and page are in the address, so a
  filtered view survives a refresh and the back button and can be bookmarked.
- A jar of more than 200 recipes opens in the list view unless you have chosen
  a layout on that device.
- The Tags page's **Recipes…** dialog searches and pages through the jar
  instead of loading all of it, and remembers your ticks across pages.

### Fixed

- **"Today" is now today where you are, not where the server is.** A server
  on UTC is already on tomorrow during a US evening, which caused two bugs:
  tonight's meals were refused as "already passed" (and Crunch Time aimed at
  tomorrow), and the Plan page drew different dates on the server than in
  the browser, making it redraw and **drop your colour scheme and collapsed
  sidebar** on reload. Your browser now tells the server its time zone, and
  the planner, spins, shopping list, exports and reports all use your date.
  The colour scheme and sidebar are also re-applied after the page loads, so
  a redraw can't reset them again.
- **Clearing or replacing a planned meal failed with "Could not update this
  slot"** once that meal had been sent to a connected calendar. The link Pickl
  keeps to the calendar event blocked the meal from being removed. It no
  longer does, and the event is still removed from your calendar. Needs the
  database migration that runs on startup.
- **The recipe search box dropped letters** when results arrived while you
  were still typing — typing "orzo" could leave "or". What you type now
  stays put.
- **Ticks on the shopping list now match between the Plan page and the
  Shopping List page.** Two causes: the sidebar's Shopping List link always
  opened the household list, even from your private plan; and returning to a
  page could show a cached copy with old ticks. The links now keep which plan
  and week you are on, the list re-reads its ticks each time it opens, and the
  Shopping List page has Household and My Private Plan tabs.
- **Connecting Google Calendar could "succeed" and then fail** with "Could
  not load your Google calendars (HTTP 403) … insufficient authentication
  scopes". Google lists each permission as its own checkbox and lets people
  untick them; Pickl stored whatever came back without checking. It now
  refuses a connection missing either calendar permission, explains which
  boxes to tick, and an existing half-granted connection shows a Reconnect
  button instead of Google's raw error.

## [2.2.0] - 2026-09-12

### Added

- **Tag many recipes at once.** Select recipes and choose Tag… to add or
  remove tags across all of them, or open Recipes… beside a tag on the Tags
  page and tick the recipes that should carry it. Add and remove only — other
  tags are never touched — and a brand-new tag name is flagged before saving
  so a typo does not quietly become a tag.
- **Favorites.** Star any recipe; stars are your own, not the household's.
  The recipe list can show only your starred recipes.
- **Choose what the jar picks from.** Crunch Time and Weekly Picks can be
  limited to your favorites and/or to recipes carrying chosen tags (all of
  them, or any), on top of the meal type. Desserts follow the same filter, and
  when nothing matches Pickl says which filter came up empty.
- **Paste a recipe in.** Recipes → Import → Paste, and Pickl pulls out the
  name, ingredients, method, times and servings from a block of text off a
  note, an email or a web page. It shows you what it worked out in the normal
  recipe form so you can fix anything it got wrong before saving — splitting a
  recipe apart is guesswork, and the guess is yours to check.
- **Import a file of recipes.** A list in Pickl's own shape, imported in one
  go, reporting on every row: what went in, what was already here, and what
  could not be read and why. Recipes already in the jar are matched by source
  URL and skipped unless you say otherwise.
- **Export recipes**, from the button on the recipe list. What comes out goes
  straight back in, so it is a backup and a way to move recipes between
  households rather than a report. It carries the recipes you can see — the
  shared pool plus your own private ones — and nothing about where they lived.
- **Select recipes in bulk.** Tick recipes, or Select All, to delete them or
  copy them in one go. Select All means what is on screen — the current tab,
  after any search — and narrowing the search drops whatever it hides from the
  selection, so a bulk action never reaches a recipe you cannot see.
- **Copy recipes between the House Jar and your Secret Stash**, from the
  selection bar, from any recipe's tile or row, or from its edit page. Anyone
  can copy a House Jar recipe into their own stash to change for themselves;
  copying into the House Jar is for admins, the same as adding a shared recipe
  by hand. It is always a copy: the original stays where it was, tags come
  with it, and copying the same recipe twice is caught.
- **A list view** for recipes, alongside the tiles, remembered per device. On a
  phone its rows become labelled cards, like the report tables.
- **Select tags in bulk to delete them**, with the same rules as deleting one:
  a tag only comes off recipes you can edit, and nothing else is touched.

### Changed

- Deleting a recipe now says how many planned meals go with it. They always
  did — a recipe's planned meals are removed with it, past ones included, so
  they also leave Past Preserves — but the confirmation only ever said "this
  cannot be undone".

### Fixed

- Searching recipes by a meal type — "dinner", "dessert", "breakfast" — found
  nothing, even though meal types show up as badges right beside the tags that
  search did find. They are stored separately from tags, so the search never
  looked at them. They now count as tags, in the recipe list, the plan page's
  recipe picker and the quick look alike. A search matches what the badge
  says: a recipe marked "Any meal" is not returned for "dinner", even though it
  can be planned for one.

## [2.1.0] - 2026-09-10

### Added

- **Pickl has a logo.** A rounded box with the pickle punched out of it, so
  whatever is behind shows through — in the header, on the sign-in and sign-up
  cards, and on the offline page. It replaces the 🥒 emoji, which was never
  really a mark.
- The favicon, the home-screen icons and the Android launcher icon are the same
  drawing. Those are painted rather than punched: they land on a tab strip or a
  wallpaper this app does not control, and a transparent pickle can sink into
  one.
- Four more colour schemes: **Golden Hour** (amber on warm paper), **Brick**
  (terracotta and warm clay), **Slate** (cool indigo on near-white) and
  **Graphite** (near-neutral, with colour kept for the things that mean
  something). Each works in light and dark, same as the two before them.
- The header follows the colour scheme instead of being the same dark green
  under all of them. One bar for both light and dark, deliberately: it reads as
  chrome rather than as page.
- The colour scheme picker shows a swatch of each palette's actual paper,
  button and link colours, in whichever mode is currently showing.
- `node scripts/check-palettes.mjs` checks every palette's contrast — body,
  muted and link text, borders, and each button's label against its own fill,
  in both modes. It reads the colours out of the stylesheet rather than keeping
  a copy, so it cannot report on a palette that is no longer the one shipping.
- A **Checks** workflow runs the type checker and that contrast script on every
  push to main and every pull request, so neither depends on someone
  remembering to run it.

### Changed

- **Fresh & Sunny is now Fresh & Crisp**, and looks nothing like it did: pale
  mint on a near-black green, with a light mode built to match rather than the
  other way round. It was close enough to Jar & Brine to be hard to tell apart.
  If you had it selected you keep it — only the name and the colours changed.
- A palette may name a different accent for dark mode. Most do not need to, but
  one designed around a dark ground does: a pale mint that carries dark ink
  beautifully at #0E1512 is a washed-out button on white paper.
- A palette is now defined by sixteen colours passed to a mixin, rather than
  163 lines of hand-written rules. Hover, active and disabled states, button
  label colours and every dark-mode accent are derived from those sixteen by
  Bootstrap's own functions. Adding a scheme was a copy-paste-and-hope job and
  is now about eighteen lines.
- Fresh & Sunny's dark-mode accents shift by a few points per channel. They
  were hand-picked tints of the light-mode hues; they are now computed tints of
  the same hues, which is what they were approximating.

## [2.0.0] - 2026-09-09

Pickl can now host more than one household, which is why this is a major
version rather than a minor one. A single-family install carries on as it was —
the migration adopts everything already there into one household — but two
things behave differently enough on an existing deployment to be worth reading
before you upgrade. Both are under **Changed**.

### Added

- **Households.** Every recipe, tag, plan entry, shopping list and audit entry
  now belongs to a household, and is reachable only from inside it — by id, by
  search, by report, and by calendar sync alike. Two households can use the
  same tag and recipe names without ever meeting. A single-family install is
  unchanged: it is simply a deployment with one household.
- Two kinds of administrator. A **household admin** runs their own family:
  members, shared recipes, settings. The **global admin** runs the deployment
  and — deliberately — has no way into any household's contents. Household
  privacy does not depend on the global admin choosing not to look.
- Signing up creates your own household, with you as its admin. Joining an
  existing household happens by invitation, so nobody arrives in a family
  without someone in it deciding so.
- Back of House now shows each admin their own job. A household admin gets
  their members and their household's name; the global admin gets the list of
  households, email delivery and the calendar integration. On a single-family
  install one person holds both and sees all of it, as before.
- The global admin can create, rename, suspend and delete households, and see
  how big each one is — members, recipes, planned meals — without any way to
  see what is in one. Deleting asks for the household's name typed out, and
  says exactly what it is about to destroy.
- A suspended household can still be signed into and read, but nothing in it
  can be changed until it is resumed. Suspending is reversible and keeps
  everything; deleting is neither.
- Pickl can be installed to a phone's home screen and runs without browser
  chrome. On Android that sits alongside the APK; on iPhone, where there is no
  sideloading, it is the only way to install Pickl at all.
- **The shopping list has its own screen**, reachable from the nav and from the
  installed app's shortcut. It was only ever a widget on the plan page, which
  is right at a desk and wrong in a shop.
- Report tables become cards on a phone, each value labelled with its column,
  instead of a ten-column grid you drag sideways with the header out of view.
- The slot editor opens as a sheet from the bottom edge on a phone, next to the
  thumb that tapped, rather than as a dialog centred over the cell.
- Pickl now says "no connection" instead of showing the browser's error page
  when the network drops. It deliberately keeps no copy of your plan, recipes
  or shopping list on the device: a remembered meal shown on an offline screen
  reads as today's, and a copy of one household's week has no business
  outliving a sign-out on a shared phone.
- A meal slot can hold several recipes: a main and a dessert, or two mains for
  a household cooking around an intolerance. Recipes in the same slot are
  colour-coded so they read apart at a glance; a slot holding one recipe looks
  exactly as it did before.
- The recipe form's tags box suggests existing tags as you type, matching the
  tag you are currently typing rather than the whole field. Arrow keys and
  Enter pick one; anything new is still a new tag.
- Tags in that box appear as removable pills — comma or Enter adds one,
  Backspace or the pill's × removes one.
- On the Tags page, a tag's recipe count links to the recipe list filtered to
  that tag.
- Desserts. A recipe can be tagged **Dessert**, which is a category rather than
  a fourth meal slot — a dessert is planned alongside a meal and told apart
  there by its own colour and a cake marker. Shaking never proposes a dessert
  as a main, and "Dessert" in the shaker adds one to the last meal ticked.

- A **Patterns** report on Past Preserves: how often each meal actually gets
  planned, average cook time by day of the week, the tag mix, dessert
  frequency, and who does the planning.
- Recipe Frequency now lists every recipe, including ones never planned, with
  when each was last planned and how long ago — so it answers "what haven't we
  had in ages?" as well as "what do we cook most". It also reports a per-month
  rate, so two different date ranges can be compared.
- Meal History gains a tag column, a tag filter, and optional grouping by week
  or month.
- The Audit Log gains a "plan changes only" filter, hiding tag, recipe and
  preference edits.

### Fixed

- Ticking an ingredient off the shopping list did nothing. Slots gained the
  ability to hold several recipes, and the list kept sending its updates
  without saying which recipe a line belonged to, so every one of them was
  rejected.
- The Audit Log's date range now means the **viewer's** day, not the server's.
  In a container the server keeps UTC time, so for anyone west of it the range
  ended early — in California, everything after 5pm fell outside a range naming
  that very date. The browser now resolves the picked dates to instants,
  because it is the only side that knows which day the user meant.
- The Audit Log's date range filtered on the date a *meal was planned for*
  rather than when the action happened. Tag edits, recipe edits and theme
  changes carry no meal date and so vanished from any dated report entirely,
  and a shake that filled the rest of the week was judged by the days it
  planned for rather than the day it ran. The range is now inclusive of both
  whole days.
- Saving a recipe tagged **Dessert** failed with "Invalid enum value". The API's
  meal-type list was written out by hand and had not gained "dessert", so the
  checkbox existed but nothing it produced could be stored. Both meal-type
  enums are now derived from the schema, and "dessert" survives the "Any meal"
  collapse rather than being silently dropped on save.

### Changed

- **Self-signup no longer joins the existing household.** Anyone signing up now
  gets their own, with themselves as its admin. If you have been telling family
  members to sign up at your URL to join the household, that no longer works —
  invite them from Back of House instead. The old behaviour cannot be kept:
  signup is open to whoever can reach the page, so joining an existing family
  by simply signing up would hand a stranger the household's calendar.
- **SMTP and the calendar integration are the global admin's alone.** They are
  deployment settings rather than household ones. On a single-family install
  the same person holds both roles and sees no difference; a second household
  admin who could previously reach those panels no longer can.
- The JSON export gives each meal an **array** of recipes rather than one
  recipe or null; an empty array is the unplanned case. Anything consuming that
  export needs updating. Classed as a minor change rather than a major one:
  the export is a convenience for moving data out, not a published API with
  callers to keep faith with.
- The Past Preserves icon is a chart rather than an amphora, so it says what
  the page does while keeping the name.

- CI now verifies the Android signing keystore opens before starting a release
  build, so a wrong secret fails immediately and names the likely culprit.
- The Android keystore type is stated explicitly via the ANDROID_KEYSTORE_TYPE
  repository variable rather than inferred from the JDK default, so a PKCS#12
  keystore works as well as a JKS one.

## [1.1.0] - 2026-09-05

A minor release rather than a patch: everything below is new,
backwards-compatible functionality, which is what MINOR means under Semantic
Versioning. Nothing here requires action on an existing deployment.

### Added

- Android app: a thin WebView shell that connects to a server address you
  supply, published as an APK from CI. Downloads, cookies, back navigation and
  offline errors are handled by the shell; the web app is unchanged inside it.
- `GET /api/health`, an anonymous probe returning the app name and version, so
  the Android connect screen can tell "unreachable" from "reachable, but not
  Pickl".
- Charts on Past Preserves: a doughnut of meals by type, horizontal bars for
  the most-planned recipes, and a line per meal type over time. Display only —
  the CSV export is unchanged.
- A second colour scheme, "Fresh & Sunny", selectable per device under
  Preferences → Appearance and working with both light and dark.
- A Tags section for renaming, merging, deleting and adding the words recipes
  are filed under.
- A bottom navigation bar on phones, replacing the off-canvas drawer.
- Server-rendered shopping list export at `/api/shopping-list/export`.
- This changelog, and the app version at the foot of the sidebar.

### Changed

- Navigation restructured: account items collapse into an avatar menu in the
  top-right, and the destinations moved into a collapsible sidebar.
- Below 768px the meal plan is one card per day instead of a table that
  scrolled sideways.
- Shell icons now come from Lucide rather than being hand-drawn.
- Recipes require only a name; every other field is optional, and "Any meal"
  acts as an override rather than another checkbox.
- Tags moved from a comma-separated column to a real table.
- Recipes offered when picking a meal are sorted alphabetically.
- The dashboard's default widget arrangement and sizes were rebuilt to match
  the intended layout, and the meal plan's columns can be resized.
- Sidebar collapse arrows sit on the right, next to the edge they move.

### Fixed

- Dark mode no longer resets on refresh. A hydration mismatch was making React
  re-render the root and discard the theme attribute set before hydration.
- Dashboard widget layouts persist across navigation, and "Reset to default"
  sticks.
- The "User Settings" icon is a gear. It had been drawn as a sun, identical to
  the light-mode toggle two rows below it.
- The slot editor's recipe search shows live results instead of filtering
  options inside a collapsed dropdown.
- The first account created (the global admin) bypasses email verification, so
  a broken SMTP configuration cannot lock everyone out.

## [1.0.0] - 2026-08-24

Initial public release: the container image published to
`ghcr.io/wallacegsr/pickl`.

### Added

- Weekly meal planning for breakfast, lunch and dinner, across a shared
  household calendar and a private per-user one.
- "Crunch Time" and "Weekly Picks" — random recipe selection for a single day
  or the rest of the week, with an option to keep or replace existing picks.
- Recipe management with tags, ingredients and visibility, and search by name,
  tag or ingredient.
- A configurable widget dashboard.
- Shopping list built from the week's plan, with on-hand tracking, clipboard
  copy and file export.
- Reports: meal history, recipe frequency and a full audit log, each
  exportable as CSV.
- Accounts with email verification, roles, invitations, and an admin area for
  users, SMTP and calendar integration.
- Google Calendar and CalDAV integration, per user, read-only overlay and
  push of planned meals.
- Light and dark themes.
- Docker deployment, with the image published to GHCR.

[Unreleased]: https://github.com/wallacegsr/pickl/compare/v2.11.1...HEAD
[2.11.1]: https://github.com/wallacegsr/pickl/compare/v2.11.0...v2.11.1
[2.11.0]: https://github.com/wallacegsr/pickl/compare/v2.10.6...v2.11.0
[2.10.6]: https://github.com/wallacegsr/pickl/compare/v2.10.5...v2.10.6
[2.10.5]: https://github.com/wallacegsr/pickl/compare/v2.10.4...v2.10.5
[2.10.4]: https://github.com/wallacegsr/pickl/compare/v2.10.3...v2.10.4
[2.10.3]: https://github.com/wallacegsr/pickl/compare/v2.10.2...v2.10.3
[2.10.2]: https://github.com/wallacegsr/pickl/compare/v2.10.1...v2.10.2
[2.10.1]: https://github.com/wallacegsr/pickl/compare/v2.10.0...v2.10.1
[2.10.0]: https://github.com/wallacegsr/pickl/compare/v2.9.0...v2.10.0
[2.9.0]: https://github.com/wallacegsr/pickl/compare/v2.8.0...v2.9.0
[2.8.0]: https://github.com/wallacegsr/pickl/compare/v2.7.4...v2.8.0
[2.7.4]: https://github.com/wallacegsr/pickl/compare/v2.7.3...v2.7.4
[2.7.3]: https://github.com/wallacegsr/pickl/compare/v2.7.2...v2.7.3
[2.7.2]: https://github.com/wallacegsr/pickl/compare/v2.7.1...v2.7.2
[2.7.1]: https://github.com/wallacegsr/pickl/compare/v2.7.0...v2.7.1
[2.7.0]: https://github.com/wallacegsr/pickl/compare/v2.6.1...v2.7.0
[2.6.1]: https://github.com/wallacegsr/pickl/compare/v2.6.0...v2.6.1
[2.6.0]: https://github.com/wallacegsr/pickl/compare/v2.5.0...v2.6.0
[2.5.0]: https://github.com/wallacegsr/pickl/compare/v2.4.1...v2.5.0
[2.4.1]: https://github.com/wallacegsr/pickl/compare/v2.4.0...v2.4.1
[2.4.0]: https://github.com/wallacegsr/pickl/compare/v2.3.0...v2.4.0
[2.3.0]: https://github.com/wallacegsr/pickl/compare/v2.2.0...v2.3.0
[2.2.0]: https://github.com/wallacegsr/pickl/compare/v2.1.0...v2.2.0
[2.1.0]: https://github.com/wallacegsr/pickl/compare/v2.0.0...v2.1.0
[2.0.0]: https://github.com/wallacegsr/pickl/compare/v1.1.0...v2.0.0
[1.1.0]: https://github.com/wallacegsr/pickl/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/wallacegsr/pickl/releases/tag/v1.0.0
