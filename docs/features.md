# What Pickl does

The full tour. The [README](../README.md) has the short version and
screenshots; [setup.md](setup.md) covers installing it.

**Plan the week.** A Sunday–Saturday grid you fill by tapping a slot, or by
letting the app choose: **🥒 Crunch Time** picks for today, **🫙 Weekly Picks**
fills the rest of the week. Either can be limited to your starred recipes and
to chosen tags, and both favor what your household rated well. Step to any
other week with the arrows above the plan, or pick a date; the shopping list
follows. A slot can hold a note instead of a recipe ("Eating out",
"Leftovers"). Drag a meal to another day, or use **Move to…** in the slot,
which also reaches the weeks on either side; **Copy last week** and **Saved
weeks** refill the empty slots of a week in one go. Days that have passed are
dimmed and read-only, so the history the reports read stays true. Repeating
meals keep a standing night in the plan, such as pizza every Friday, taking
turns through every recipe with a tag. When recipes have nutrition, each day
shows what it adds up to for one person; tap it to see what each meal adds, or
turn it off in your preferences. On a phone the week comes first and the page
opens on today.

**Keep the recipes.** A shared House Jar plus a Secret Stash only you can see,
with server-side search (several terms separated by commas must all match),
filters for meal, tags, favorites and quick recipes, sorting by name, newest or
plan history, and paging that stays fast at thousands of recipes. Select many
at once to tag, copy between jar and stash, or delete. Import a recipe from a
link (most recipe sites publish the recipe in a form Pickl can read), a pasted
recipe or a whole file. Moving from Paprika, its export brings the whole
collection, photos and categories included. Export everything or just what a search found. On
Android, or with Pickl installed as an app, share a recipe page to Pickl and
it opens as an import. Give a recipe photos, a cover and a gallery. Add them
from a file or, on a phone, straight from the camera; covers show as
thumbnails in the jar and on the plan. Recipes can carry nutrition per
serving. A household admin can let people make a public, read-only link to a
recipe for someone without an account.

**Cook from it.** Each recipe has its own page: ingredients you can tick off,
scaled to however many you're feeding, and the method as numbered steps where
any time a step mentions ("20 minutes") is a button that starts a timer.
**Units** shows any recipe in metric or imperial, oven temperatures and tin
sizes included, and each person can choose which they always want.
**Start cooking** shows one step at a time in large type and keeps the screen
on; the **Cook** tab on a phone opens whatever is planned next. Afterwards,
**We made it** records the cook with 1–5 stars and a note, and the plan shows
each past meal's stars, or a star to rate it.

**Shop from it.** The ingredients your meals need as a checklist, plus
anything else you add by hand, with text or CSV download — on the plan
dashboard and on its own screen. Show it for today, the next 7 days or the
week, or on the Shopping page tap the dates and choose any others, up to 31
days. Ticked items move down to a Crossed off section. Everyone looking at the
list sees each other's ticks within a few seconds, so two people can split a
shop. It works with no signal as well: a note says how old the list is, and
what you tick or add is sent when the connection comes back. **By meal** keeps
each recipe's lines apart; **Combined** adds up the same ingredient across
recipes ("2 onions" and "1 onion, sliced" become "3 onions") and sorts the list
by supermarket aisle, which you can correct per item. Amounts are in your own
units, so in metric a cup of flour adds to 500 g of it. Things the household
always has, such as salt or olive oil, can be marked as staples so they stay
off the list.

**Ask it from Home Assistant.** Personal API tokens give Home Assistant (or
anything else) tonight's dinner, the week, recipes and the shopping list. Read
and change tokens can also decide a meal, fill the week, and tick off or add
shopping items. A calendar feed puts the plan on any calendar. An assistant
token lets a voice or chat assistant (Home Assistant's Assist, Claude, anything
that speaks MCP) find recipes by what's in the fridge, suggest meals, which
wait for you to accept them, and add things to the shopping list. A household
admin turns it on; it's off by default. See [api.md](api.md).

**Mirror it into your calendar.** Planned meals can be pushed to Google
Calendar or any CalDAV server, and your own events can be drawn beside the
plan. See [calendars.md](calendars.md).

**Look back.** Past Preserves reports what was planned — meal history, recipe
frequency, patterns, ratings (best rated, least liked, most cooked and recent
notes), and an audit log — with CSV export.

**Choose a meal quickly.** The slot picker suggests your favorites and recipes
you haven't cooked lately before you type anything, and each row says when it
was last cooked and how long it takes.

**Make it yours.** Each person picks light or dark mode and one of six colour
schemes, applied before the first paint so the page never flashes the wrong
one. "Today" is worked out in the browser's own time zone, so an evening in
one zone and a server in another still agree on what day it is. The plan
dashboard's widgets can be dragged, resized and hidden from **Edit layout**,
and the arrangement is saved per person.

**Keep it yours.** Two-factor sign-in with any authenticator app, recovery
codes for a lost phone, and a switch that closes sign-up to strangers. See
[SECURITY.md](../SECURITY.md).
