# Pickl

> **Out of the pickle, onto the plate.**

A self-hosted web app for a household's recipes and weekly meal plan. One
shared recipe jar and calendar for the family, a private one for each person,
and a button that decides dinner when nobody can.

Next.js 16 (App Router, React 19, TypeScript) · SQLite via Drizzle ORM · Auth.js
credentials with email verification · react-bootstrap.

![The Pickl dashboard: a Sunday-to-Saturday meal grid, the shake controls, a recipe quick look and the shopping list](docs/screenshot-dashboard.png)

*`/plan` — drag, resize or hide any widget; the arrangement is saved per user.*

## What it does

**Plan the week.** A Sunday–Saturday grid you fill by tapping a slot, or by
letting the app choose: **🥒 Crunch Time** picks for today, **🫙 Weekly Picks**
fills the rest of the week. Either can be limited to your starred recipes and
to chosen tags, and both favour what your household rated well. A slot can
hold a note instead of a recipe ("Eating out", "Leftovers"). Drag a meal to
another day, or use **Move to…** in the slot; **Copy last week** and **Saved
weeks** refill the empty slots of a week in one go. Days that have passed are
dimmed and read-only, so the history the reports read stays true. Repeating
meals keep a standing night in the plan, such as pizza every Friday, taking
turns through every recipe with a tag. On a phone the week comes first and
the page opens on today.

**Keep the recipes.** A shared House Jar plus a Secret Stash only you can see,
with server-side search (several terms separated by commas must all match),
filters for meal, tags, favorites and quick recipes, sorting by name, newest or
plan history, and paging that stays fast at thousands of recipes. Select many
at once to tag, copy between jar and stash, or delete. Import a recipe from a
link (most recipe sites publish the recipe in a form Pickl can read), a pasted
recipe or a whole file; export everything or just what a search found. On
Android, or with Pickl installed as an app, share a recipe page to Pickl and
it opens as an import. Give a recipe photos, a cover and a gallery. Add them
from a file or, on a phone, straight from the camera; covers show as
thumbnails in the jar and on the plan. Recipes can carry nutrition per
serving. A household admin can let people make a public, read-only link to a
recipe for someone without an account.

**Cook from it.** Each recipe has its own page: ingredients you can tick off,
scaled to however many you're feeding, and the method as numbered steps where
any time a step mentions ("20 minutes") is a button that starts a timer. **Start cooking** shows one
step at a time in large type and keeps the screen on; the **Cook** tab on a
phone opens whatever is planned next. Afterwards, **We made it** records the
cook with 1–5 stars and a note, and the plan shows each past meal's stars, or
a star to rate it.

**Shop from it.** The week's ingredients as a checklist, plus anything else
you add by hand, with text or CSV download — on the plan dashboard and on its
own screen. Ticked items move down to a Crossed off section. **By meal** keeps each recipe's lines apart; **Combined** adds up
the same ingredient across recipes ("2 onions" and "1 onion, sliced" become
"3 onions") and sorts the list by supermarket aisle, which you can correct per
item. Things the household always has, such as salt or olive oil, can be marked
as staples so they stay off the list.

**Ask it from Home Assistant.** Personal API tokens give Home Assistant (or
anything else) tonight's dinner, the week, recipes and the shopping list. Read
and change tokens can also decide a meal, fill the week, and tick off or add
shopping items. A calendar feed puts the plan on any calendar. An assistant
token lets a voice or chat assistant (Home Assistant's Assist, Claude, anything
that speaks MCP) find recipes by what's in the fridge, suggest meals, which
wait for you to accept them, and add things to the shopping list. A household admin turns it on; it's off by
default. See [docs/api.md](docs/api.md).

**Mirror it into your calendar.** Planned meals can be pushed to Google
Calendar or any CalDAV server, and your own events can be drawn beside the
plan. See [docs/calendars.md](docs/calendars.md).

**Look back.** Past Preserves reports what was planned — meal history, recipe
frequency, patterns, ratings (best rated, least liked, most cooked and recent
notes), and an audit log — with CSV export.

| The recipe jar | A recipe, to cook from |
| --- | --- |
| ![The Recipes page: filter sidebar, search, and recipe tiles](docs/screenshot-recipes.png) | ![A recipe page scaled from 4 to 6 servings, with its rating, nutrition, step timers and cook history](docs/screenshot-recipe.png) |

| The combined shopping list | Ratings in Past Preserves |
| --- | --- |
| ![The shopping list combined by aisle, one item opened to show which meals need it](docs/screenshot-shopping.png) | ![The Ratings report: best rated, least liked, most cooked and recent notes](docs/screenshot-reports.png) |

| On a phone | Choosing a meal | Cooking |
| --- | --- | --- |
| ![The plan on a phone as an agenda, opened on today](docs/screenshot-phone-plan.png) | ![The slot picker as a bottom sheet, with a note instead of a recipe and suggestions not cooked lately](docs/screenshot-phone-picker.png) | ![Cook mode on a phone: one step in large type, with its timer running](docs/screenshot-phone-cook.png) |

The picker suggests your favorites and recipes you haven't cooked lately before
you type anything, and each row says when it was last cooked and how long it
takes.

## Roles & permissions

| | Shared recipes | Shared calendar | Own private recipes & calendar | Other people's |
| --- | --- | --- | --- | --- |
| **Member** | view | view; edit if an admin allows it | full | none |
| **Admin** | full | full | full | can view and edit private calendars |
| **Global admin** | full | full | full | as admin; role and active status can never be changed |

- The **first account ever created** becomes an admin and the permanent
  **global admin** (`isGlobalAdmin`), so the system always has at least one
  admin. Everyone after that signs up as a member.
- A member's access to *edit* the shared calendar is a per-user switch
  (`canAccessSharedCalendar`); everyone can view it. Deactivated accounts are
  refused at login.
- Every rule is enforced server-side in the API routes — see
  `src/lib/permissions.ts` and `src/lib/planContext.ts` — not just hidden in
  the UI.

Manage people at **`/admin`** ("Back of House"), where admins can also add a
user directly (with a temporary password shown once) or send an email invite
that expires in 24 hours.

## Preferences

`/preferences` is self-service only: each route acts on the caller's own
record. It covers the display name, the login email (confirmed from the new
address, so a typo can't lock anyone out), the password, calendar connections,
light/dark mode, one of six colour palettes, and which tag chips the recipe
picker offers. Changing the password signs out every other device.

A forgotten password is reset from the login page: Pickl emails a link that
works once, for an hour, and signs out every device on the account when used.
It needs working mail — without SMTP the link is only written to the server log.

Light/dark and the palette are applied before first paint, so the page never
flashes the wrong theme. "Today" is worked out in the browser's own time zone,
so an evening in one zone and a server in another still agree on what day it
is.

## Deploying

The published image is `ghcr.io/wallacegsr/pickl:latest` (also tagged per
release). A minimal stack:

```yaml
services:
  pickl:
    image: ghcr.io/wallacegsr/pickl:latest
    restart: unless-stopped
    ports: ["3000:3000"]
    volumes: ["pickl-data:/data"]
    environment:
      NEXTAUTH_SECRET: "generate-with-openssl-rand-base64-32"
      NEXTAUTH_URL: "https://pickl.example.com"
      APP_BASE_URL: "https://pickl.example.com"
      DATABASE_PATH: "/data/app.db"
volumes:
  pickl-data:
```

`NEXTAUTH_URL` and `APP_BASE_URL` must be the URL people actually open: they
sign the session, build email links, and form the Google OAuth redirect. The
container applies pending migrations on startup, so a new image is a pull and
a restart — **back up `app.db` first**, as a migration can rewrite a table.

Full notes on Portainer, NAS bind mounts, reverse proxies and storage:
[docs/deployment.md](docs/deployment.md).

## Local development

Node.js 24, the version the Docker image and CI use (Node 20 is end-of-life).
`better-sqlite3` is a native addon. Since v13 it ships prebuilt binaries for
the common platforms; anywhere else it compiles on install, which needs Python
3.10+ and the "Desktop development with C++" workload on Windows, or the usual
build tools on macOS and Linux. Keep it on v12 or newer — v11 crashes on Node 24.

```bash
npm install
cp .env.example .env.local   # fill in the values below
npm run dev                  # http://localhost:3000
```

The database is created on first use and migrations are applied automatically.

| Variable | What it's for |
| --- | --- |
| `NEXTAUTH_SECRET` | Signs session JWTs. `npx auth secret` or `openssl rand -base64 32`. |
| `NEXTAUTH_URL` | Where the app is served, e.g. `http://localhost:3000`. |
| `APP_BASE_URL` | Base for email links and the Google OAuth redirect. Usually the same. |
| `DATABASE_PATH` | SQLite file. Defaults to `./data/app.db`. |
| `SMTP_HOST` / `PORT` / `USER` / `PASS` / `FROM` | Fallback mail settings, used only when none are saved in `/admin`. With neither, verification links are logged to the console — which is what you want locally. |

| Script | Purpose |
| --- | --- |
| `npm run dev` | Dev server. |
| `npm run build` | Production build, including type checking. |
| `npm run lint` | ESLint (`eslint.config.mjs`). |
| `npm start` | Applies migrations, then serves the build. |
| `npm run db:generate` | Generate a migration from `src/db/schema.ts`. |
| `npm run db:migrate` | Apply pending migrations to `DATABASE_PATH`. |
| `npm run db:seed` | A few sample recipes. Safe to re-run. |

`src/db/index.ts` hands out the database as a lazy proxy rather than
connecting at import time — `next build` imports every route module, and an
eager connection opened a handle (and ran migrations) in each build worker.
Keep imports of that module side-effect free.

## More

- [docs/calendars.md](docs/calendars.md) — Google and CalDAV sync, reading
  events back onto the plan, and the trust boundary around them.
- [docs/api.md](docs/api.md) — the `/api/v1` endpoints, tokens, and Home
  Assistant configuration.
- [docs/deployment.md](docs/deployment.md) — Docker, Portainer, NAS bind
  mounts, ports, reverse proxies, storage.
- [docs/architecture.md](docs/architecture.md) — the dashboard widgets, how
  migrations run, and the shape of the source tree.
- [CHANGELOG.md](CHANGELOG.md) — what changed, per release.
- [SECURITY.md](SECURITY.md) — reporting a vulnerability.

An Android wrapper lives in `android/`; its `versionName` is kept in step with
`package.json`, and the version showing in the sidebar is the one running.

## Licence

[MIT](LICENSE).
