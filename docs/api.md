# The Pickl API

A small JSON API under `/api/v1`, built for Home Assistant but usable from
anything that can send an HTTP request: show tonight's dinner on a dashboard,
let a voice assistant pick a meal, tick items off the shopping list from a
phone widget, or put the plan on a wall calendar.

## Turning it on

API access is **off** for every household until a household admin turns it on
under **Back of House → Household → Home Assistant & API**. The same form sets
the household's **time zone**. The API uses that zone to work out "today" and
the times in the calendar feed, because, unlike a browser, Home Assistant does
not tell Pickl where it is. Leave it unset and the server's own zone is used.

Turning API access off stops every token in the household straight away.
Turning it back on brings them back.

## Tokens

Each person makes their own tokens under **Preferences → API tokens**. A token
acts as the person who made it and can do nothing they couldn't do in the
browser:

- it sees only their household
- private recipes stay private
- someone without access to the shared calendar can't use it through a token
  either

Deactivating a user, moving them to another household, or the token passing
its expiry date stops the token.

| Access            | Can                                                                                       |
| ----------------- | ----------------------------------------------------------------------------------------- |
| Read only         | Every `GET` below except the calendar feed.                                               |
| Read and change   | All of that, plus deciding meals, filling the week, and ticking or adding shopping items. |
| Calendar feed     | Only `calendar.ics`. Meant to be pasted into a calendar app as a link.                    |
| Assistant (MCP)   | Only `/api/mcp`, for voice and chat assistants. Reads, suggests meals for a person to accept, and adds to the shopping list. See [Assistants](#assistants-mcp). |

A token is shown once when it's made. Pickl stores only a SHA-256 fingerprint of
it, so a lost token can't be recovered. Revoke it and make another. Each person
can have up to 20.

Send it in a header:

```
Authorization: Bearer pkl_…
```

The API never accepts a browser session cookie, and the JSON endpoints never
accept a token in the URL. Only the calendar feed and the assistant endpoint do
that (as `?key=`), because calendar apps and Home Assistant's MCP client can't
send headers. A feed key opens the feed and nothing else, and an assistant
token opens `/api/mcp` and nothing else, so a link that ends up somewhere it
shouldn't exposes no more than that.

### Errors and limits

Errors are JSON, `{ "error": "…" }`, with the usual status:

| Status | Meaning                                                                                         |
| ------ | ----------------------------------------------------------------------------------------------- |
| `400`  | Bad input: an impossible date, an unknown meal type, an empty item.                             |
| `401`  | No token, or a token that's wrong, revoked or expired, or whose owner has been deactivated.     |
| `403`  | The token's access doesn't cover this, or API access is off for the household.                  |
| `404`  | Not found, or not visible to this token's owner. The two are deliberately indistinguishable.    |
| `409`  | `decide-today` found the meal already planned. See below.                                       |
| `429`  | More than 120 requests a minute on one token. `Retry-After` says when to try again.             |

Twenty failed attempts from one address in fifteen minutes lock that address out
for the rest of the window. No response is cached (`Cache-Control: no-store`).

### Common parameters

- **`date`**: `YYYY-MM-DD`. Defaults to today in the household's time zone.
- **`scope`**: `shared` (the household calendar, the default) or `private` (the
  token owner's own calendar).

Recipe and shopping-list `url` fields are links to the matching page in Pickl,
built from `APP_BASE_URL`.

## Reading

### `GET /api/v1/status`

Checks a token and shows what it's attached to.

```json
{
  "app": "pickl",
  "version": "2.6.1",
  "household": "Alder",
  "user": "Alder Admin",
  "token": { "name": "Home Assistant", "scope": "read" },
  "time_zone": "America/New_York",
  "today": "2026-10-28"
}
```

### `GET /api/v1/meals?date=&scope=`

One day. `breakfast`, `lunch` and `dinner` are display strings: several recipes
in a slot are joined with " & ", and `null` means nothing is planned. They are
what a sensor's state wants. `meals` has the detail.

A slot can hold a note instead of recipes, such as "Eating out". Its `meals`
list is then empty, its display string is the note, and `notes` has the words
again, with `null` for a slot without one. `meals` only ever holds recipes, so
a client iterating it never meets an item without an `id`.

```json
{
  "date": "2026-10-28",
  "day_of_week": "Wednesday",
  "is_today": true,
  "scope": "shared",
  "breakfast": null,
  "lunch": "Pork Stew",
  "dinner": "Tomato Soup",
  "meals": {
    "breakfast": [],
    "lunch": [{ "id": "…", "name": "Pork Stew", "is_dessert": false, "prep_minutes": 18, "cook_minutes": 23, "total_minutes": 41, "servings": 4, "url": "https://pickl.example/recipes/…", "repeating": false }],
    "dinner": [{ "id": "r-soup", "name": "Tomato Soup", "…": "…" }]
  },
  "notes": { "breakfast": null, "lunch": null, "dinner": null }
}
```

### `GET /api/v1/plan/week?date=&scope=`

The Sunday–Saturday week containing `date`. Each entry in `days` has the same
shape as `/meals`, `notes` included, plus `is_past`. `unplanned_remaining`
counts the empty slots from today to the end of the week, per meal, which is
handy for an "nothing planned for Thursday" automation. A slot with a note
counts as planned.

A meal placed by a repeating-meal rule (set up under **Repeating meals** on the
plan page) carries `"repeating": true` in `meals`; any other has `false`. The
rules write their meals into the plan four weeks ahead, so the feed, the
calendar and this endpoint all see them like any other meal. Asking for a
week further out than that fills it in first.

```json
{
  "week_start": "2026-10-25",
  "week_end": "2026-10-31",
  "today": "2026-10-28",
  "scope": "shared",
  "unplanned_remaining": { "breakfast": 3, "lunch": 0, "dinner": 1 },
  "days": [{ "date": "2026-10-25", "day_of_week": "Sunday", "is_past": true, "is_today": false, "breakfast": null, "lunch": null, "dinner": "Tomato Soup", "meals": { "…": "…" } }]
}
```

### `GET /api/v1/recipes`

Search the recipe jar. All parameters are optional.

| Parameter     | Meaning                                                                        |
| ------------- | ------------------------------------------------------------------------------ |
| `q`           | Search text; comma-separated terms must all match.                             |
| `tag`         | A tag name. Repeat it for several.                                             |
| `match`       | `all` (default) or `any`: how several tags combine.                            |
| `meal`        | `breakfast`, `lunch`, `dinner` or `dessert`. Repeat it for several.            |
| `favorites`   | `true` for the token owner's starred recipes only.                             |
| `max_minutes` | Total time at most this.                                                       |
| `jar`         | `shared` (the House Jar, default) or `mine` (the owner's Secret Stash).        |
| `limit`       | 1–50, default 20.                                                              |

```json
{
  "total": 49,
  "count": 1,
  "recipes": [{ "id": "…", "name": "Beef Bake", "meal_types": ["dinner"], "tags": ["Weeknight"], "favorite": false, "total_minutes": 45, "last_planned": null, "url": "…" }]
}
```

### `GET /api/v1/recipes/{id}`

One recipe, with the ingredients as a list and the method split into steps, the
same way the recipe page shows them.

```json
{
  "id": "r-soup",
  "name": "Tomato Soup",
  "jar": "shared",
  "meal_types": ["lunch"],
  "tags": [],
  "prep_minutes": 10,
  "cook_minutes": 30,
  "total_minutes": 40,
  "servings": 4,
  "ingredients": ["1kg tomatoes", "1 onion"],
  "steps": ["Roast.", "Blend."],
  "source_url": null,
  "nutrition": { "calories": 320, "protein_g": 9, "carbs_g": 41, "fat_g": 12 },
  "photos": [
    { "id": "…", "width": 1600, "height": 1067, "content_type": "image/jpeg", "url": "…" }
  ],
  "url": "…"
}
```

`photos` is in display order, the cover first, and empty when the recipe has
none. Each `url` is the photo below.

`nutrition` is per serving, as the recipe states it. Any of its four values
can be `null`, and `nutrition` itself is `null` when the recipe gives none.
The recipe list doesn't include it.

Amounts in `ingredients` and `steps` are as the recipe has them, here and in
the shopping list, whichever units the token's owner sees in the app.

### `GET /api/v1/recipes/{id}/images/{imageId}`

The photo itself, as JPEG, PNG or WebP, with the token in the header like any
other call. A photo never changes once stored (a new one gets a new id), so
it is sent with a year-long private cache lifetime and its SHA-256 as the
`ETag`. A photo on a recipe the token's owner cannot see is a `404`, the same as
the recipe. Add `?size=thumb` for a small copy, about 320 pixels, for a
dashboard tile; a photo without one comes back full size.

### `GET /api/v1/shopping-list?date=&scope=`

The week's shopping list. It has the ingredients of every planned recipe, then
anything added by hand. Item ids are stable for as long as the plan doesn't
change. A recipe line's id starts `r_`, an added item's `x_`.

An item the household marked as always in the cupboard (salt, olive oil) has
`staple: true`. It stays in `items`, so nothing an automation reads
disappears, but `to_buy`, the count of what isn't ticked off yet, leaves
staples out: a sensor counting salt would never reach zero.

`combined` is the app's **Combined** view: the same lines added up by food
("2 onions" and "1 onion, sliced" become "3 onions") and grouped by aisle in
the order a shop is usually walked, staples last. Its `sources` are the ids
in `items` behind each line. To tick a combined line off, `PATCH` each of
them.

```json
{
  "week_start": "2026-10-25",
  "scope": "shared",
  "to_buy": 15,
  "total": 18,
  "items": [
    { "id": "r_2026-10-26_FlOKXTvuMLTAt_wL", "text": "1kg tomatoes", "on_hand": false, "staple": false, "source": "recipe", "date": "2026-10-26", "meal_type": "dinner", "recipe": { "id": "r-soup", "name": "Tomato Soup" } },
    { "id": "x_2bdbd505-…", "text": "Bin bags", "on_hand": false, "staple": false, "source": "extra", "date": null, "meal_type": null, "recipe": null }
  ],
  "combined": [
    { "label": "1 kg tomatoes", "aisle": "produce", "aisle_name": "Fruit & veg", "food_key": "tomato", "on_hand": false, "staple": false, "sources": ["r_2026-10-26_FlOKXTvuMLTAt_wL"] }
  ]
}
```

### `GET /api/v1/calendar.ics?key=&scope=`

An iCalendar feed of the plan from a week ago to three weeks ahead, for Home
Assistant's **Remote Calendar** integration or any calendar app that subscribes
to a link. It needs a **Calendar feed** key. Each meal is an hour long, at
08:00, 12:00 or 18:00 in the household's time zone, and links to its recipe.
A note ("Eating out") is an event too, titled with its words, so the evening
shows as spoken for.

The **Calendar feed** option in Preferences gives the whole link, ready to
paste.

## Changing things

These need a **Read and change** token. Everything they do shows in Past
Preserves' audit log as done by the token's owner, `via API token "…"`.

### `POST /api/v1/plan/decide-today`

Picks today's meal, like 🥒 Crunch Time. The body is optional:

```json
{
  "meal_type": "dinner",
  "include_dessert": false,
  "tags": ["Quick"],
  "tag_match": "all",
  "favorites_only": false,
  "overwrite": false,
  "scope": "shared"
}
```

`meal_type` defaults to `dinner`. Send `meal_types` (a list) to decide several
at once. If any of them is already planned, with recipes or a note, nothing
changes unless `overwrite` is `true`:

```json
{ "error": "Already planned (dinner: Tomato Soup). Send \"overwrite\": true to replace it.", "planned": [{ "meal_type": "dinner", "recipes": ["Tomato Soup"], "note": null }] }
```

The answer to a successful call has a one-line `message` meant for speaking or
a notification:

```json
{
  "date": "2026-10-28",
  "message": "dinner: Chicken Tacos",
  "results": [{ "meal_type": "dinner", "recipe": { "id": "…", "name": "Chicken Tacos" } }],
  "note": null
}
```

`note` explains when the filters left nothing to choose from.

### `POST /api/v1/plan/fill-week`

Fills the empty slots from today to Saturday, like 🫙 Weekly Picks. It takes the
same body, but with `meal_types` (default `["dinner"]`) instead of `meal_type`.
With `overwrite: true` it replaces what's already planned too.

```json
{
  "filled": 3,
  "unfilled": 0,
  "message": "Planned 3 meals.",
  "filled_slots": [{ "date": "2026-10-29", "meal_type": "dinner" }],
  "note": null
}
```

### `POST /api/v1/shopping-list`

Adds an item to the week's list: `{ "text": "Oat milk", "date": "…", "scope": "…" }`.
`date` is any day in the week and defaults to today. The new item comes back
with `201`.

### `PATCH /api/v1/shopping-list/items/{id}`

Ticks an item off, or back on: `{ "on_hand": true }`. This works for recipe
lines and added items alike. `POST` does the same, for tools that can only
send `POST`. Pass `?scope=private` for an item on the owner's own list.

### `DELETE /api/v1/shopping-list/items/{id}`

Removes an added item. A recipe's ingredient can't be deleted, only ticked off.
To drop it, change the plan.

## Assistants (MCP)

`/api/mcp` is a [Model Context Protocol](https://modelcontextprotocol.io)
server, so a conversation agent can look things up in Pickl and suggest meals:
"I have chicken thighs, potatoes and bell peppers, what can I make for dinner?",
then "put the first one on Sunday". It works with Home Assistant's Assist
(whatever model is behind it, local or not), Claude, and any other client that
supports remote MCP servers over Streamable HTTP.

Make an **Assistant (MCP)** token. Pickl shows it as a link,
`https://pickl.example/api/mcp?key=pkl_…`, which is all most clients need. A
client that can send headers can use `/api/mcp` with
`Authorization: Bearer pkl_…` instead, which keeps the token out of server logs.

**It can't change the plan.** An assistant token reads recipes and the plan,
and leaves suggestions. They wait on the plan page ("HA Assist suggested 3
meals. Review") until someone who may edit that calendar accepts them, all or
some, or turns them down. A suggestion for a day that already has a meal says
what it would replace, and is not ticked to start with. Accepting is recorded in
the audit log as the person who accepted, "suggested by" the token. Ten pending
suggestions per calendar at most; an eleventh retires the oldest.

**It can add to the shopping list.** That is the one thing it changes
directly, because "we're out of milk" is no use as a suggestion someone has to
go and accept. It only adds: nothing is removed, ticked or reworded, and a
wrong addition is one line anyone can remove with a tap. Each addition is in
the audit log as the token's owner, with the token named.

| Tool            | What it does                                                                                                                   |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `find_recipes`  | Searches recipes. `ingredients` ranks by how many of the listed ingredients a recipe uses. Also `query`, `meal`, `favorites_only`, `max_minutes`, `limit`. |
| `get_recipe`    | One recipe by id or name: ingredients, steps, times, servings.                                                                 |
| `get_meal_plan` | The plan day by day from `start` for `days` (7 by default), with which meals are still empty, notes such as "Eating out", and today's date. |
| `suggest_meals` | Suggests `meals: [{ date, meal, recipe }]`, with an optional `note`. Returns a link to the review page.                         |
| `add_to_shopping_list` | Adds `items` (up to 20, such as `["milk", "2 lemons"]`) to this week's list. Anything already on the list and not yet bought is skipped. |

All five take `calendar`: `household` (the default) or `personal`. Dates can be
`YYYY-MM-DD`, `today`, `tomorrow` or a weekday (`friday` is the next Friday,
today included). A recipe can be named instead of given by id. Answers are short
plain text, written for a small local model to read aloud, and every error
says what to fix.

The server is stateless: each `POST` is one JSON-RPC message and gets a JSON
answer. There is no session and no server-sent stream (`GET` is `405`). It
offers tools only, no prompts or resources.

### Home Assistant

1. In Pickl, make an **Assistant (MCP)** token and copy the link.
2. In Home Assistant, **Settings → Devices & services → Add integration →
   Model Context Protocol**, and paste the link as the server URL.
3. Open your conversation agent's options (Ollama, OpenAI, Anthropic, …) and
   tick Pickl among the tools it may use.

The model has to support tool calling. Smaller local models do better when the
agent's instructions mention Pickl, for example: "For meals and recipes, use the
Pickl tools. Suggested meals have to be accepted in Pickl."

If Pickl is reached through a reverse proxy, its access log records the full
URL, token included. Leave query strings out of that log, or accept that
whoever reads it could read your recipes and plan and leave suggestions, and
nothing more. Revoke the token if it gets out.

## Home Assistant

Put the token in `secrets.yaml`:

```yaml
pickl_token: "Bearer pkl_…"
```

### Tonight's dinner as a sensor

```yaml
# configuration.yaml
rest:
  - resource: https://pickl.example/api/v1/meals
    headers:
      Authorization: !secret pickl_token
    scan_interval: 900
    sensor:
      - name: "Dinner tonight"
        unique_id: pickl_dinner_tonight
        value_template: "{{ value_json.dinner or 'Nothing planned' }}"
        json_attributes_path: "$.meals"
        json_attributes:
          - dinner
      - name: "Lunch today"
        unique_id: pickl_lunch_today
        value_template: "{{ value_json.lunch or 'Nothing planned' }}"

  - resource: https://pickl.example/api/v1/shopping-list
    headers:
      Authorization: !secret pickl_token
    scan_interval: 900
    sensor:
      - name: "Shopping list to buy"
        unique_id: pickl_shopping_to_buy
        value_template: "{{ value_json.to_buy }}"
        unit_of_measurement: items
        json_attributes:
          - items
```

### Buttons and voice: decide dinner, add to the list

```yaml
rest_command:
  pickl_decide_dinner:
    url: https://pickl.example/api/v1/plan/decide-today
    method: POST
    headers:
      Authorization: !secret pickl_token
    content_type: application/json
    payload: '{"meal_type": "dinner"}'

  pickl_add_item:
    url: https://pickl.example/api/v1/shopping-list
    method: POST
    headers:
      Authorization: !secret pickl_token
    content_type: application/json
    payload: '{"text": {{ item | tojson }}}'
```

A script that decides and says what it picked:

```yaml
script:
  decide_dinner:
    sequence:
      - action: rest_command.pickl_decide_dinner
        response_variable: pickl
      - action: notify.notify
        data:
          message: >-
            {% if pickl.status == 200 %}Tonight: {{ pickl.content.results[0].recipe.name }}
            {% else %}{{ pickl.content.error }}{% endif %}
      - action: homeassistant.update_entity
        target:
          entity_id: sensor.dinner_tonight
```

### The plan on a calendar

Make a **Calendar feed** token. Add the **Remote Calendar** integration in Home
Assistant, then paste the link Pickl shows. Meals appear as events on the
calendar card, and automations can trigger on them like any other calendar.
