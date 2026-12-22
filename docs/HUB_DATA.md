# Where Daily Hub data lives (Dec 2026)

GitHub holds the site's code. Live data is moving off GitHub into Firestore (project `daily-hub-todos`),
so the site keeps working, and nothing is lost, if GitHub access goes away again.

| Firestore doc | Holds | Written by |
| --- | --- | --- |
| `todos/main` | to-dos (`items`), `reminders`, `history`, `now`, `protocol` | the page (sync-core), scripts/todo_lib.py, scripts/reminders.py |
| `friends/main` | `people`, `budget`, `health`, `bible` | the page |
| `todos/hub` | published data files, `files.<key>` = `{at, env}` | cloud scheduled tasks via scripts/hub_lib.py |
| `todos/hubhist` | the two big price-history files, same shape | scripts/hub_lib.py |
| `todos/hubkey` | `pub` (SPKI, base64) and `priv` (the private key, locked with the site passphrase) | the page, the first time it is unlocked |

The security rules allow any document under `todos/` and `friends/`; nothing else.

## Published data files (`todos/hub`)

- `<key>` is the site path with every non-letter/digit turned into `_`:
  `data/market/2026-12-23.json.enc` is `data_market_2026_12_23_json_enc`.
- `env` is a JSON string. Encrypted files use `{"v":"pk1","kid":"hub","k","iv","ct"}`:
  RSA-OAEP-SHA256 wraps a fresh AES-256-GCM key. Cloud jobs need only the public key, never the passphrase.
- `data/manifest.json` in the hub is plain JSON listing dates published there; the page merges it with the GitHub manifest.
- `data/close/<date>.json.enc` holds the morning brief's Brain Food, word and Daily Case for that day; the page
  merges it into that day's calendar `close`.

## How the page reads it

`fetchDataFile(path)` in index.html asks `DHHub.pick()` (hub-data.js): the hub copy wins whenever it exists,
else the GitHub copy. Only publish a path to the hub from a job that keeps it fresh. `decryptEntry()` opens `pk1`/`hub` envelopes with the hub private key. So a tab that
loads data through `fetchDataFile` + `decryptEntry` gets cloud data for free.

New shared data for tabs: put user-edited records in `todos/main` or `friends/main` (as Reminders and Budget do),
and machine-made data in `todos/hub` through `scripts/hub_lib.py put`. Keep each doc well under Firestore's
1 MiB limit (`todos/hub` is about 250 KB when full).

## Publishing from a job

```
python3 scripts/hub_lib.py put data/market/2026-12-23.json.enc /tmp/dh-market.json   # seals, publishes, deletes the plain file
python3 scripts/hub_lib.py manifest market 2026-12-23
python3 scripts/hub_lib.py status
```

## Backups

`scripts/backup_export.py <repo> <out_dir>` zips both Firestore docs, the hub docs and the site's code. The nightly
cloud task uploads it to the "Daily Hub Backups" folder in Eli's Google Drive and keeps 30 daily copies plus
the first copy of each month.
