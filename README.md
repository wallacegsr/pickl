<div align="center">

<img src="public/icon.svg" width="112" height="112" alt="">

<h1>Pickl</h1>

<p><em>Out of the pickle, onto the plate.</em></p>

<p>
<strong>A self-hosted meal planner for a household.</strong><br>
One shared recipe jar and weekly plan, a private one for each person,<br>
and a button that decides dinner when nobody can.
</p>

<p>
<a href="https://github.com/wallacegsr/pickl/releases/latest"><img src="https://img.shields.io/github/v/release/wallacegsr/pickl?label=release" alt="Latest release"></a>
<a href="https://github.com/wallacegsr/pickl/actions/workflows/checks.yml"><img src="https://github.com/wallacegsr/pickl/actions/workflows/checks.yml/badge.svg?branch=main" alt="Checks"></a>
<a href="LICENSE"><img src="https://img.shields.io/github/license/wallacegsr/pickl" alt="License: MIT"></a>
</p>

<h3>
<a href="https://github.com/wallacegsr/pickl/releases/latest/download/app-release.apk">Download APK</a> ·
<a href="https://apps.obtainium.imranr.dev/redirect?r=obtainium://add/https://github.com/wallacegsr/pickl">Obtainium</a> ·
<a href="docs/setup.md">Setup</a> ·
<a href="docs/features.md">Features</a> ·
<a href="#documentation">Docs</a>
</h3>

<p><sub>F-Droid and IzzyOnDroid: <a href="docs/android-app-stores.md">not listed yet</a></sub></p>

</div>

![The Pickl plan: Shake things up, the week's meals with today highlighted, a recipe quick look and today's shopping list](docs/screenshot-dashboard.png)

## What it does

- **Plans the week.** 🫙 Weekly Picks fills the empty slots and 🥒 Crunch Time
  decides tonight, favoring what your household rated well.
- **Keeps the recipes.** Import from a link, or bring a whole collection from
  Paprika. Add photos, tags and nutrition, and search thousands quickly.
- **Helps you cook.** Scale the servings, switch between metric and imperial,
  tap a time in a step to start a timer, or cook one step at a time in large
  type.
- **Writes the shopping list.** The week's ingredients, added up across
  recipes and sorted by aisle. Everyone sees each other's ticks, and it works
  with no signal.
- **Connects.** Meals go to Google Calendar or CalDAV, your own events show
  beside the plan, and Home Assistant or an AI assistant can ask what's for
  dinner.
- **Looks back.** Meal history, ratings and the patterns in what you eat.

Everything in detail: [docs/features.md](docs/features.md).

| The recipe jar | A recipe, to cook from |
| --- | --- |
| ![Recipe tiles with a search box, filters for meal and tags, and Add Recipe](docs/screenshot-recipes.png) | ![Thai Green Curry scaled from 4 to 6 servings, with a step timer running and the cook history](docs/screenshot-recipe.png) |

| The shopping list | Ratings |
| --- | --- |
| ![The week's shopping list by aisle, one item opened to show the three meals that need it](docs/screenshot-shopping.png) | ![The Ratings report: best rated, least liked, most cooked and recent notes](docs/screenshot-reports.png) |

| On a phone | Choosing a meal | Cooking |
| --- | --- | --- |
| ![The week as an agenda, opened on today](docs/screenshot-phone-plan.png) | ![The meal picker as a bottom sheet, with a note instead of a recipe](docs/screenshot-phone-picker.png) | ![Cook mode: one step in large type, with its timer running](docs/screenshot-phone-cook.png) |

## Documentation

- [Setup](docs/setup.md): run the server, first sign-in and roles, the phone
  app, local development.
- [Features](docs/features.md): everything Pickl does.
- [Deployment](docs/deployment.md): Portainer, NAS bind mounts, reverse
  proxies, email, storage.
- [Calendars](docs/calendars.md): Google and CalDAV sync, and your events on
  the plan.
- [API](docs/api.md): the `/api/v1` endpoints, tokens, Home Assistant and
  assistants.
- [Android app stores](docs/android-app-stores.md): signed releases,
  Obtainium, IzzyOnDroid and F-Droid.
- [Architecture](docs/architecture.md): the dashboard, migrations and the
  source tree.
- [Changelog](CHANGELOG.md) · [Security](SECURITY.md)

Built with Next.js 16, React 19, TypeScript, SQLite (Drizzle ORM), Auth.js and
Bootstrap.

## Licence

[MIT](LICENSE).
