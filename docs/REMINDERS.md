# Reminders tab

Eli and Claude share one list. Firestore doc `todos/main`, field `reminders` = `{ v:1, items:{ <id>: reminder } }`
(the security rules allow only `todos/main` and `friends/main`). Plain, not encrypted, so a Claude session can read it.

reminder = `{ id, text, due:"YYYY-MM-DD", time:"HH:MM" or "", repeat:none|daily|weekly|monthly|yearly,
alerts:[days before due, 0 = on the day], note, done, doneAt, by:eli|claude, created, updated (ms), sent:["<due>@<days>"] }`

- Each reminder is its own field; the newest `updated` wins. `sent` is merged, never dropped. Deleting leaves
  `{ deleted:true }` for 60 days (the page clears it), so an old copy can't bring a reminder back.
- Checking off a repeating reminder moves `due` to its next date (past today if it fell behind), it never stays done.
- Times are US Central. An alert with no time goes off at 8:00 AM.

Files: `reminders/store.js` (sync, its own listener on todos/main via `window.__dhFire`), `reminders/ui.js` (screen),
`reminders/reminders.css`. After changing any of them bump `?v=` in index.html and sw.js, and `VERSION` in sw.js.

## From a Claude session (any device, no GitHub step)

`pip install requests`, then from the repo:

    python3 scripts/reminders.py add "Book date night" --due 2026-12-26 --time 17:00 [--repeat weekly] [--alerts 3,1,0] [--note "..."]
    python3 scripts/reminders.py list [--all] [--json]
    python3 scripts/reminders.py edit <id> --due 2027-01-02
    python3 scripts/reminders.py done <id>     |  undo <id>  |  remove <id>
    python3 scripts/reminders.py check --json            # what to tell Eli now
    python3 scripts/reminders.py check --mark            # same, and records them as sent

`check` returns each reminder whose alert time has come and that Eli hasn't been told about (only the newest
alert per reminder, alerts older than 3 days are skipped), plus one-time reminders past due and not done.
Run `--mark` only after the message has gone out, or call `mark-sent <id> <key...>` with the `keys` it printed.

Never put reminders in a repo queue or a GitHub Actions job: that is what got the old repo disabled (AUDIT.md).
