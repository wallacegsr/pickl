# The Android app in app stores

Where the Android app can be installed from, and what each listing needs.
Installing it yourself is in [setup.md](setup.md#get-the-phone-app).

| Source | State | Signed by |
| --- | --- | --- |
| GitHub releases (direct download) | Live from 2.10.4 | The project's release key |
| [Obtainium](https://obtainium.imranr.dev) | Live: reads the GitHub releases, no listing needed | The project's release key |
| [IzzyOnDroid](https://apt.izzysoft.de/fdroid/) | Not listed; needs a request | The project's release key (Izzy ships the GitHub APK) |
| [F-Droid](https://f-droid.org) | Not listed; needs a merge request | F-Droid's own key (F-Droid builds from source) |

Android refuses to update an app with an APK signed by a different key. So
someone who installs from F-Droid has to keep updating from F-Droid, and
someone on the GitHub, Obtainium or IzzyOnDroid builds stays on those.

## What is already in place

Both stores read the listing from the repository, so it changes with the code:

- `fastlane/metadata/android/en-US/`: the title, short and full
  descriptions, icon, phone screenshots, and a changelog per `versionCode`
  (`changelogs/23.txt` is 2.10.4). Add one for each release that changes the
  app, 500 characters at most.
- Every release is tagged `vX.Y.Z`, and the app's `versionName` in
  `android/app/build.gradle.kts` matches the tag.
- From 2.10.4, each release carries a signed `app-release.apk`. The
  certificate's SHA-256 fingerprint is in [setup.md](setup.md#get-the-phone-app).
- The app's dependencies are all free software (AndroidX, Material Components,
  Kotlin coroutines), and it has no tracking or analytics.

## IzzyOnDroid

IzzyOnDroid takes the APK straight from the GitHub release, so the version
people get is the same one, signed with the same key.

1. Open a new issue at
   [codeberg.org/IzzyOnDroid/repodata](https://codeberg.org/IzzyOnDroid/repodata/issues)
   using the app request template.
2. Give it:
   - Source: `https://github.com/wallacegsr/pickl`
   - Package name: `com.wallacegsr.pickl`
   - License: MIT
   - APK: attached to each GitHub release as `app-release.apk`
   - Metadata: `fastlane/metadata/android/en-US` in the repository
   - What it is: the Android app for a self-hosted Pickl server; it needs a
     Pickl server to connect to.
3. Answer any questions in that issue. Once it is accepted, the app's page is
   `https://apt.izzysoft.de/fdroid/index/apk/com.wallacegsr.pickl`, and it can
   be linked from the README.

## F-Droid

F-Droid builds the app from source with its own build server and signs it
with its own key. A listing is a merge request adding one file to
[fdroiddata](https://gitlab.com/fdroid/fdroiddata). Expect review to take
weeks.

1. Fork `fdroiddata` on GitLab and add `metadata/com.wallacegsr.pickl.yml`:

   ```yaml
   Categories:
     - Recipe Manager
     - Shopping List
     - Calendar & Agenda
   License: MIT
   SourceCode: https://github.com/wallacegsr/pickl
   IssueTracker: https://github.com/wallacegsr/pickl/issues
   Changelog: https://github.com/wallacegsr/pickl/blob/HEAD/CHANGELOG.md

   AutoName: Pickl

   RepoType: git
   Repo: https://github.com/wallacegsr/pickl.git

   Builds:
     - versionName: 2.10.4
       versionCode: 23
       commit: e4059d9ea315dbeae6dfa4e8d1f8301da715090e
       subdir: android/app
       gradle:
         - yes
       prebuild: sed -i -e '/versionNameSuffix = "-$buildSha"/d' build.gradle.kts

   AutoUpdateMode: Version
   UpdateCheckMode: Tags ^v[0-9.]+$
   CurrentVersion: 2.10.4
   CurrentVersionCode: 23
   ```

   The `prebuild` line matters. A release build normally names itself
   `2.10.4-<commit>`, and F-Droid checks the built APK's version against
   `versionName`, so it removes the commit suffix before building.
   `commit` is the full hash of the `v2.10.4` tag; F-Droid's update checker
   adds later versions by itself from new `v` tags.

2. Check it locally if you have `fdroidserver` installed:
   `fdroid readmeta`, `fdroid lint com.wallacegsr.pickl`, and
   `fdroid build -v -l com.wallacegsr.pickl`.
3. Open the merge request with the "App inclusion" template, and answer the
   reviewers there.

Once it is published, the app's page is
`https://f-droid.org/packages/com.wallacegsr.pickl/`, and it can be linked
from the README.

Later, F-Droid can instead publish the project's own signed APK if its build
reproduces it byte for byte (a reproducible build, configured with `Binaries`
and `AllowedAPKSigningKeys`). Then everyone could update from any source.
That needs the release build to be reproducible first, which hasn't been
tested.
