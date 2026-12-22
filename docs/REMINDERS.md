# Reminders tab

Eli and Claude share one record. Firestore doc `todos/main`, field `reminders` (the security rules allow only
`todos/main` and `friends/main`). Plain, not encrypted, so a Claude session can read it. Anyone holding the public web
key can read it too, like the to-do list, so keep health details, addresses and account numbers out of it.

    { v:2,
      items:   { <id>: { id, text, due:"YYYY-MM-DD", time:"HH:MM"|"", repeat:none|daily|weekly|monthly|yearly,
                         alerts:[days before, 0 = on the day], note, done, doneAt, by:eli|claude, created, updated, sent:["<due>@<days>"] } },
      rhythms: { <id>: { id, text, every:<days>, cat:love|home|car|dog|health|money|work|other, last:"YYYY-MM-DD",
                         guess:true if `last` was never logged, on, note, snoozeTo, nudged:["YYYY-MM-DD"], updated } },
      perks:   { <id>: { id, card, name, amount, period:monthly|quarterly|semiannual|annual, on, note,
                         used:{ <periodKey>:true }, skip:{ <periodKey>:true }, nudged:["<periodKey>@end"], updated } },
      smart:   { s_<key>: { id, text, why, on:"YYYY-MM-DD", until:"YYYY-MM-DD"|"", source:calendar|email|todo|idea,
                         kind:gift|prep|follow-up|renewal|money|home|other, state:new|snoozed|done|dismissed, snoozeTo, sentAt, by, updated } },
      todo:    { <to-do id>: { id, snoozeTo, nudged:["YYYY-MM-DD"], updated } } }

Period keys: `2026-12`, `2026-Q4`, `2026-H2`, `2026`. Amex credits all reset on the calendar.

- Each entry is its own field (`reminders.<group>.<id>`); the newest `updated` wins; `sent` and `nudged` are merged.
  Deleting leaves `{ deleted:true }` for 60 days (the page clears it, and done or dismissed suggestions too).
- Checking off a repeating dated reminder moves `due` to its next date. A to-do's age comes from its id (base-36 time).
- Times are US Central. A dated alert with no time goes off at 8:00 AM.

## Radar rules (reminders/ui.js `radar()` and scripts/reminders.py `radar()` must stay the same)

- Rhythm: shows from 15% of its interval before due; nudges once due, then at most every 3 days until logged or snoozed.
- Credit: shows when not used or skipped and the period ends within 7 / 21 / 30 / 45 days (monthly / quarterly / half / year);
  one nudge per period at 4 / 10 / 21 / 30 days left. Credits lapsing together go out as one nudge.
- Suggestion: shows from `on` until `until`; nudges once.
- To-do: urgent after 7 days, chill after 21, or past its own due date; at most one per check, before noon, each at most weekly.
- `check` sends at most 3 nudges per run on top of the dated alerts.

Links to the other tabs (to-dos with a due date, Budget bills, odd charges, Amex credit lines): docs/LINKS.md.

Files: `reminders/store.js` (sync; its own listener on todos/main via `window.__dhFire`), `reminders/ui.js` (Radar,
Reminders, Rhythms and Credits views), `reminders/reminders.css`. After changing any of them bump `?v=` in index.html
and sw.js, and `VERSION` in sw.js.

## From a Claude session (any device, no GitHub step)

`pip install requests`, then from the repo run `python3 scripts/reminders.py --help` (the docstring lists every command).
The timed check and the smart pass are in docs/REMINDERS-ROUTINE.md.

Never put reminders in a repo queue or a GitHub Actions job: that is what got the old repo disabled (AUDIT.md).
