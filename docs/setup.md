# Setting up Pickl

1. [Run the server](#run-the-server)
2. [First sign-in](#first-sign-in)
3. [Get the phone app](#get-the-phone-app)
4. [Local development](#local-development)

## Run the server

Pickl runs as one Docker container with a SQLite database in a volume. The
image is `ghcr.io/wallacegsr/pickl:latest`, also tagged per release
(`ghcr.io/wallacegsr/pickl:2.10.4`).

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

- **`NEXTAUTH_SECRET`** signs sign-in sessions. Generate one with
  `openssl rand -base64 32` and keep it: changing it signs everyone out.
- **`NEXTAUTH_URL` and `APP_BASE_URL`** must be the address people actually
  open. They sign the session, build the links in emails, and form the Google
  Calendar redirect.
- **HTTPS** is needed for the Android app, installing Pickl as an app, the
  camera, and opening the shopping list with no signal. A reverse proxy with a Let's Encrypt certificate, a Cloudflare
  Tunnel or Tailscale all work.

**Updating** is a pull and a restart: the container applies any pending
database migrations as it starts. **Back up `app.db` first**, as a migration
can rewrite a table.

Portainer, NAS bind mounts, reverse proxies, ports, email and storage are
covered in [deployment.md](deployment.md).

## First sign-in

Open the address and sign up. **The first account ever created becomes the
admin**, and its admin rights can never be removed, so the server always has
one. Everyone after that signs up into a household of their own, or is added
or invited to yours by an admin. When everyone is in, the first admin can turn
off **Anyone can sign up** under Back of House → Households; invites still work.

In **Back of House** (the account menu at the foot of the sidebar), an admin:

- adds people directly, with a temporary password shown once, or emails an
  invite that expires in 24 hours (email needs SMTP, set up there too);
- sets the household's **time zone**, which times meals pushed to calendars
  and answers "what's for dinner" for Home Assistant;
- turns on the API for Home Assistant and assistants, and public recipe links.

| | Shared recipes | Shared plan | Own private recipes and plan | Other people's |
| --- | --- | --- | --- | --- |
| **Member** | view | view; edit if an admin allows it | full | none |
| **Admin** | full | full | full | can view and edit private plans |
| **First admin** | full | full | full | as admin; role and active status can never be changed |

Whether a member can edit the shared plan is a switch per person; everyone
can view it. A deactivated account can't sign in. Every rule is enforced by
the server, not only hidden in the interface; see `src/lib/permissions.ts`
and `src/lib/planContext.ts`.

Each person's **User Settings** cover their name, sign-in email (confirmed
from the new address), password, calendar connections, light or dark mode, one
of six colour schemes, metric or imperial, whether the plan shows nutrition,
and which tags the meal picker offers. Changing the password signs out every
other device. A forgotten password is reset from the sign-in page by an emailed
link that works once, for an hour, and signs out every device when used.
Without SMTP that link is only written to the server log.

**Two-factor sign-in** is under Preferences → Password & security. Scan the
code with an authenticator app and save the ten recovery codes it gives you:
each signs you in once if you lose your phone. Someone who has lost both can
be let back in by whoever runs the server:

```bash
docker compose exec pickl node scripts/reset-two-factor.mjs someone@example.com
```

Calendar sync is set up per person; see [calendars.md](calendars.md). Home
Assistant and the API: [api.md](api.md).

## Bring your recipes

**From Paprika**, choose Export in its settings (in the File menu on a
computer) and pick **Paprika Recipe Format**. In Pickl, open Recipes → Import →
From a file and choose the `.paprikarecipes` file it made.

- Photos come along, and categories become tags. A rating, difficulty or
  anything else Pickl has no field for goes in the recipe's notes. Favorites
  aren't carried over.
- Keep Pickl open until it's done. If it stops part way, import the same
  file again: recipes already in the jar are skipped.
- An admin can add them for the whole household. Anyone can add them privately.

**From another Pickl**, export there (Recipes → ⋯) and choose that file.

## Get the phone app

**Android.** Install the app, then enter your server's address. It checks the
address really is a Pickl server and opens straight into it from then on.

| Where | |
| --- | --- |
| **Direct download** | [app-release.apk](https://github.com/wallacegsr/pickl/releases/latest/download/app-release.apk), the latest release. Allow your browser to install apps when Android asks. |
| **[Obtainium](https://obtainium.imranr.dev)** | [Add Pickl to Obtainium](https://apps.obtainium.imranr.dev/redirect?r=obtainium://add/https://github.com/wallacegsr/pickl). It installs from this repository's releases and offers each new version. |
| **F-Droid** and **IzzyOnDroid** | Not listed yet. What a listing needs, and the files for it, are in [android-app-stores.md](android-app-stores.md). |

Release APKs are signed with one key, whose certificate's SHA-256 fingerprint
is:

```
0D:BE:A1:60:AB:4A:56:6C:9E:59:FF:BE:E5:17:8C:9C:47:F0:6D:31:3F:CD:3A:2D:32:11:56:D0:9E:D5:64:38
```

To check a download against it, use AppVerifier on the phone, or
`apksigner verify --print-certs app-release.apk` on a computer. Releases before
2.10.4 have no APK. A debug build installed from a CI run is a separate app,
"Pickl (debug)"; remove it once the release is installed, since only the
release receives updates.

**iPhone and anything else.** Open your Pickl address in the browser and
choose **Add to Home Screen** (or **Install** in Chrome and Edge). Pickl
then opens in its own window, like an app.

The Android app's internals and how to build it: [android/README.md](../android/README.md).

## Local development

Node.js 24, the version the Docker image and CI use. `better-sqlite3` is a
native addon: it ships prebuilt binaries for the common platforms, and
anywhere else compiles on install, which needs Python 3.10+ and the "Desktop
development with C++" workload on Windows, or the usual build tools on macOS
and Linux. Keep it on v12 or newer; v11 crashes on Node 24.

```bash
npm install
cp .env.example .env.local   # fill in the values below
npm run dev                  # http://localhost:3000
```

The database is created on first use and migrations are applied
automatically.

| Variable | What it's for |
| --- | --- |
| `NEXTAUTH_SECRET` | Signs session JWTs. `npx auth secret` or `openssl rand -base64 32`. |
| `NEXTAUTH_URL` | Where the app is served, such as `http://localhost:3000`. |
| `APP_BASE_URL` | Base for email links and the Google OAuth redirect. Usually the same. |
| `DATABASE_PATH` | SQLite file. Defaults to `./data/app.db`. |
| `SMTP_HOST` / `PORT` / `USER` / `PASS` / `FROM` | Fallback mail settings, used only when none are saved in Back of House. With neither, verification links are logged to the console, which is what you want locally. |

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
connecting at import time: `next build` imports every route module, and an
eager connection opened a handle (and ran migrations) in each build worker.
Keep imports of that module free of side effects.

The source tree, the dashboard widgets and how migrations run are described
in [architecture.md](architecture.md).
