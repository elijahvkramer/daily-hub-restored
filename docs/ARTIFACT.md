# The Daily Hub as a Claude artifact (Dec 2026)

Eli asked (Dec 22, 2026) to move the whole Daily Hub into a Claude artifact and make future edits there.
The artifact is **"Daily Hub"**, slug `5d85f6b1-5712-40cc-8691-9c67fb2cd4ce`,
https://claude.ai/artifact/CYpgDoMQNHi8zdAnFSAeKF (private to Eli).

The page is this repo's site, with three adapters, built by `scripts/artifact_build.py`:

| Piece | What it does |
| --- | --- |
| `artifact/fire.js` | Stands in for the Firebase calls (`doc`, `getDoc`, `onSnapshot`, `runTransaction`, `deleteField`, anonymous auth). Data lives in the artifact's own database (`claude.use("db")`). |
| `artifact/net.js` | Wraps `fetch`. `api.anthropic.com` goes to Claude through the artifact's `sample` capability (no API key; web search when asked). Every other site goes through the **Parallel Search** connector's `web_fetch` (live CNBC quotes, open-meteo, ESPN, NPR, NY Fed...). Proxy URLs are unwrapped first. Yahoo, CNBC intraday charts and picture searches fail fast so the page uses its saved copies. File exports go through the `downloads` capability. |
| import map | three.js r170 from jsdelivr for Health's 3D body (`health/body3d.js` = `body3d.src.js`). |

Declared capabilities: `db` (owner and editors only), `sample` (web search, images), `mcp` (Parallel Search `web_fetch`),
`downloads`, `ui` (no Share/Comment row).

## Database layout

Each Firestore doc keeps its name, as a collection of small docs: `todos/main` -> `todos/main/f/<docId>`.
A top-level field that is a map is one doc per key (`reminders~items`, `budget~t202612`, `files~data_calendar_2026_12_23_json_enc`),
any other field one doc (`items`, `people`). Bodies are `{"v": value}`; a value over 180,000 characters is split into
`<docId>+0`, `<docId>+1`... as `{"c","i","n"}`. Same docs as Firestore: `todos/main`, `friends/main`, `todos/hub`,
`todos/hubhist`, `todos/hubkey`. Encrypted fields (budget, health, hub files, hub key) stay encrypted.

## How Claude sessions read and write it

Python can't reach the artifact database. A Claude session moves files with the claude-artifacts tools:

1. `db_list(slug, "todos/main/f", as_file=true)` -> a list file.
2. `DH_ADB_IN=<list file> DH_ADB_OUT=<dir> python3 scripts/reminders.py check --json` (or `check --mark`, `links.py run`,
   `todo_lib.add_items`): with `DH_ADB_IN` set they read the artifact copy and write `<dir>/writes.json` instead of Firestore.
3. `db_write_files(slug, files=writes.json["files"])`, then `db_write(slug, ops=writes.json["deletes"])` if any.
   Writes carry `ifVersion`; if one is refused, a page edit came first: list again and redo.
   Put `<dir>` inside the session's working directory (for example `./adb-out`), never under /tmp: db_write_files may
   refuse files there. Tested from a cloud session on Dec 22, 2026: list, `check --json`, and a write with ifVersion.

Other tools: `scripts/adb.py join <list file>` (logical JSON), `adb.py plan <list file> <col/id> <new.json> <dir>`.

Hub data: cloud jobs and the Mac still publish to Firestore `todos/hub`. `scripts/hub_bridge.py <hub list> <hubhist list> <dir>`
plans the copy into the artifact (only changed files, same pruning).

## Editing the page

Edit the artifact's files directly (`list_files`, `read_file`, `edit_version` with `path`, or `publish_files` in patch mode),
or change this repo and rebuild with `scripts/artifact_build.py` + `publish_files`. Keep `artifact/*.js` here in step.
The live index.html may not match a fresh rebuild byte for byte, so change index.html with `edit_version` and `path`
(small text edits) rather than publishing a rebuilt copy over it. Other files can go up with `publish_files` in patch mode.

## iPhone widget

"Daily Hub Today" (https://claude.ai/artifact/ACSkbC7rX27KPA62fEVJUD) is a Home Screen widget that shows what needs
Eli today and opens the Daily Hub. Its scheduled task rewrites only its data.json each morning from `reminders.py`.

## What doesn't carry over

- Face ID unlock (removed Dec 28, 2026: the artifact frame blocks WebAuthn). Phones can set a 6-digit PIN instead, docs/PHONE.md.
- Offline use, the home-screen app icon and site notifications (no service worker). Reminder alerts still come from Claude.
- Intraday price charts (CNBC charts come back cut short through the reader); daily history comes from the saved files.
- Outside pictures: news photos, company logos. Game tiles show drawn icons where no logo loads; every game logo is one of the artifact's own files (games/; the six LinkedIn ones are LinkedIn's own SVGs, copied Dec 29 through Eli's Chrome) (Dec 29: the build no longer strips the NYT ones).
- Voice entry in Health (the Claude iPhone app blocks the microphone in artifacts); the keyboard's mic works.
- PDF lab reports for Health's Claude reader; photos and screenshots work.

## Computer navigation (Dec 29, 2026)

At 900px and wider the tabs sit in a top bar, not the old left sidebar (Eli: "go with the main 5 and smaller for the rest").
Home, Reminders, News, Portfolio and Budget at full size; after a thin line, Weather, Health, Games and Friends a step smaller.
Brief, Theme and Lock are icon buttons (names show at 1600px and wider). The CSS block starts at the comment "top bar on the
computer", just before "---- panels ----". It reorders the existing tab buttons with `order`, so the HTML and JS are unchanged.
Phones (under 900px) keep their header tabs and More (phone.js).

## Look: Editorial, Ledger (Dec 29, 2026)

Eli picked "Ledger Mono" from the theme previews (https://claude.ai/artifact/ArHeZNcPJ5Nah2oXbb6QC9) and asked for
"Ledger Glass" as a background choice under the Theme button. Theme > Look has three choices, saved per device in
localStorage `dh-look`: **Ledger** (default; class `lg` on `<html>`), **Ledger Glass** (`lg` + `lg-tint`, a soft wash of
the picked Color behind frosted cards) and **Original** (no class: the sky look from before, with the Font list).
All the styles are in `theme/ledger.css`, loaded last in `<head>`. The sky classes stay on, so light or dark still
follows the clock (Theme > Sky); ledger.css hides the sky band and turns the white-on-sky page heads to ink.
Fonts: Geist, figures in IBM Plex Mono. A new page head that puts white text on the sky needs a matching
`html.lg.glass.sky` rule in ledger.css.

Later the same day Eli switched: "I think I prefer editorial actually." **Editorial** is now the default (class `lg lg-ed`:
warm stone paper, Newsreader serif headings and card titles, Inter text and figures, tabs underlined in muted teal; it keeps its
own teal, so the Color picker is hidden while it is on). Theme > Look lists Editorial, Ledger, Ledger Glass and Original, saved
as localStorage `dh-style` (the earlier `dh-look` key is no longer read, so everyone starts on Editorial).
