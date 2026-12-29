# What the "Reminders check" routine runs

Runs at 7:44 AM, 11:44 AM and 4:44 PM CT. Needs a clone of elijahvkramer/daily-hub-restored and `pip install requests`.

## Every run

0. `python3 scripts/links.py run --json` (ties to-dos that have a due date to reminders, closes the ones whose to-do is
   finished; see docs/LINKS.md). If `added` has anything, one line in the message: "I set a reminder for <to-do> on <day>".
1. `python3 scripts/reminders.py check --json`
2. If `alerts`, `overdue` or `nudges` has anything, write Eli one short message: dated alerts first, then nudges, one line
   each, in plain words, no ids. Overdue one-time reminders: mention each at most once a day (first run of the day only).
3. Only after the message has gone out: `python3 scripts/reminders.py check --mark`
   (same selection, now recorded, so the next run doesn't repeat it). Nothing due: post nothing.

## 7:44 AM run only: the smart pass, before step 1

Read, don't change: Google Calendar for the next 30 days on every calendar he has (primary, Hub Birthdays, Brooklyn + Eli,
Family, Holidays, Redtail), the to-do list (`python3 scripts/reminders.py radar --json` shows it), and what is already on
the tab (`python3 scripts/reminders.py suggestions --json`). Then add up to 3 new ideas that a sharp chief of staff would
raise and that the fixed reminders don't already cover, each with

    python3 scripts/reminders.py suggest "<what to do, one line>" --key <stable-key> --why "<one line: why now>" \
        --on <first day to show> --until <last useful day> --source calendar|todo|idea --kind gift|prep|follow-up|renewal|money|home|other

Use a stable key (event id or subject + date, like `cal-<eventid>-gift`) so a later run updates rather than duplicates.

When a calendar event makes an open to-do time-bound (a meeting with someone the to-do names, a deadline it is for),
tie a reminder to the to-do instead of a new idea: `python3 scripts/links.py remind-todo <to-do id> --due <day before or
the day> --time 09:00 --why "<one line>"`. It closes on its own when the to-do is finished.

Worth raising: birthdays and anniversaries a week or so out (gift, card, text), double-bookings, an event that needs prep
or a booking (travel, drill weekends, client meetings, dinners), holidays coming with nothing planned with Brooklyn,
year-end or deadline-tied money moves that match his to-dos, and a to-do that a calendar event makes urgent.
Not worth raising: payments. Every bill and subscription is on autopay (loans, renters insurance, Tesla items,
streaming, gym, Walmart+, Uber One); only rent is paid by hand (Eli, Dec 29, 2026). Never post or suggest "pay X" for
anything but rent. A renewal is worth a line only as a keep-or-cancel decision, never as a payment. Amex credits are
benefits to use, not bills: keep those. Also not worth raising: anything already on the tab as a dated reminder, rhythm or credit; ideas he dismissed
(state `dismissed`: also skip ideas of the same kind and subject for 30 days); anything about health, money balances or
other people's private matters (the record can be read by anyone with the site's public key).

When a calendar event clearly shows a rhythm happened (a dinner reservation for two = date night), say so in the message
and offer to log it. Log it only if he says yes: `python3 scripts/reminders.py rhythm-did <id> --date <YYYY-MM-DD>`.

## When he tells Claude something

- "Remind me to X on/at Y" -> `add` (dated). "Remind me every so often to X" -> `rhythm-add --every <days>`.
- "I used the lululemon credit" -> `perk-used plat_lulu`. "Got her flowers" -> `rhythm-did rh_flowers`.
