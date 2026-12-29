# Links between the tabs

Eli, Dec 22 2026: "The whole idea with the reminders / budget / EVERYTHING on my website is that I want it to be
interconnected and intuitive." This is how the tabs share what they know.

## Where the data is, and who can see it

| Tab | Record | Who can read it |
|---|---|---|
| To-dos | Firestore `todos/main` field `items` | the site and any Claude session (public web key) |
| Reminders (dated, Radar, Rhythms, Credits) | `todos/main` field `reminders` | the site and any Claude session (public web key) |
| Budget | `friends/main` field `budget`, encrypted with the site passphrase | only the unlocked site |
| Calendar | `data/calendar/*.json.enc`, encrypted with the site passphrase | only the unlocked site (Claude reads Google Calendar itself) |

So links that touch Budget or the calendar run in the unlocked site (`link/hub.js`), and links between to-dos and
reminders run in both the site and `scripts/links.py`, with the same rules and the same ids, so neither can duplicate
the other. Nothing private goes into the shared record: no amounts, no account numbers, no health details, and loans,
medical and betting bills go in as a plain "Loan payment due" / "A bill is due".

## The link field

A reminder (`reminders.items.<id>`) or an idea (`reminders.smart.<id>`) can carry

    link: { t: "todo" | "bill" | "tx", id: <to-do id | hash of the Budget merchant key | Budget transaction key>,
            auto: true (follows its source) | false (Claude set the date), finished: true (it already finished its to-do) }

| Rule | Id | Runs in |
|---|---|---|
| A to-do with a due date gets a reminder, heads-up the day before and on the day at 8:00 AM. Renaming or re-dating the to-do changes it; finishing the to-do marks it done; clearing the due date removes it; deleting the reminder keeps it gone until the to-do gets a new date. | `t_<to-do id>` | site + links.py |
| Checking that reminder off finishes the to-do (8 seconds later, so Undo still works). | | site |
| Claude can tie a reminder to a to-do with no due date (`links.py remind-todo`). It closes with the to-do. | `t_<to-do id>`, `auto:false` | links.py |
| A to-do with its own open reminder is left off Radar's "Sitting on your list" and the check's to-do nudge. | | site + reminders.py |
| A Budget bill due in the next 31 days becomes a repeating reminder (heads-up 2 days before and on the day). Only rent: Eli said on Dec 29, 2026 that every other bill and subscription is on autopay (loans, renters insurance, Tesla), so those never become payment reminders. A reminder he already had for the same thing within 4 days (like "Pay rent") gets the link instead of a second copy. | `b_<hash>` | site |
| A charge Budget flags as much bigger than usual, or as charged twice, in the last 21 days becomes one Radar idea with "Open in Budget". | `s_bg-<hash>` | site |
| An Amex credit line on a Platinum or Gold statement marks that credit used for its period (Credits shows "seen on your statement"). | perks `used` + `seenOn` | site |
| Any Radar idea can become a to-do ("Add to to-dos"). | | site |

The site runs the rules only on a copy the server has confirmed (`DHRem.synced()`), never on a cached one.
The site runs the Budget rules whenever Budget changes on any unlocked device, so they stay current as long as Eli
opens the site now and then; a Claude session can't read Budget and doesn't try.

## For a Claude session

    python3 scripts/links.py run --json        # to-do rules (what the Reminders check runs first)
    python3 scripts/links.py remind-todo <to-do id> --due 2027-01-05 --time 09:00 --why "Meeting with them on the 6th"
    python3 scripts/links.py links             # every linked reminder

Never use a repo queue or GitHub Actions for any of this (AUDIT.md).
