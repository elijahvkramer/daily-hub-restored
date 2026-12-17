# Daily Hub — recovered copy (rebuilt 2026-12-17)

GitHub blocked `elijahvkramer/daily-hub` on 2026-11-25 (API reason: `tos`). No clone of
the repo existed on this Mac, so this folder was rebuilt from the copies that did.

## Where each piece came from

| Piece | Source | As of |
|---|---|---|
| `index.html` (the whole site, ~900 KB) | `~/Documents/Cowork OS/_daily-hub-deploy/upload/` | Sep 11, 2026 |
| `scripts/refresh_calendar.py`, `enrich_news.py`, `refresh_rates.py` | same upload folder | Sep 11, 2026 |
| `scripts/build_crossword.js`, `cw_lib.js`, `dh_crypto.py`, `og_image.py`, `refresh_quotes.py`, `refresh_sports.py`, `data/*.enc` | rebuilt from the Sep 9–11 git patches (kept outside this repo) (as first created; later edits to these files are only partial in the patches) | Sep 9–10, 2026 |

## Still missing

- Anything committed after Sep 11 (e.g. Firestore to-do list intake, `scripts/queue_todo.py`, the "To-do Intake" workflow).
- `sw.js`, `manifest.webmanifest`, favicons/app icons, `README.md`, `daily-brief.yml` and any other workflow files.
- Repository secrets (Actions secrets are never in the code; re-create them in the new repo).

## Keys

Only one key-like value is in the code: the Firebase web `apiKey` in `index.html`. That
kind of key is meant to be public and is not by itself a reason for a takedown. Locking it
down in Google Cloud (HTTP referrer restriction) and tightening Firestore rules is still wise.

The calendar-refresh workflow and the daily-brief prompt were recovered but taken out on purpose. See AUDIT.md.
