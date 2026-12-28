# Daily Brief (Dec 28, 2026)

Eli, Dec 28: the old full-screen Morning Brief was too long and opened every time on his phone. He wants one pop-up,
computer only, the first time he is on the Hub each day. He picked design "A4" from a preview: a sky header with three
glass tiles (calendar, weather, market), what needs him with Done and Snooze, the next few days as cards, and his oldest to-do.

Files: `brief/brief.js`, `brief/brief.css`. index.html's `mbOnUnlock`, `mbDaily` and `mbOpen` hand off to `window.DHBrief`
(the old Morning Brief code stays only as a fallback if brief.js fails to load).

- When: never by itself on a phone (same test as phone.js: iPhone/Android phone user agent, or a coarse pointer on a screen
  500px or narrower). On a computer, the first time the unlocked Hub is on screen each day (the day turns at 4 AM). The day
  is saved in localStorage (`dh-brief-day`) and in the artifact database (`brief/seen`), so reloads and second windows
  don't repeat it. A phone open does not use up the day. The Brief button in the top bar opens it on any device.
- Calendar tile: the published calendar file (fetchDay). Weather: `S.wx`. Market: live CNBC quotes for S&P 500, Dow,
  Nasdaq, refreshed every minute while open. Any tile with no data is left out.
- Needs you (at most 5, ranked): dated reminders due today or late (red), credits ending within 7 days (amber; $50 and up
  get their own row, smaller ones are bundled), rhythms that are due. A dated reminder that only says to use credits is
  covered by the credit rows and closes with them. The total of the amounts shown is "at stake".
- Done / Snooze write the Reminders record through `window.DHRem`: reminder Done = done (repeating: next date); Snooze =
  due tomorrow (repeating: `briefSnooze` = tomorrow, hidden only in the Brief). Credit Done = used this period; Snooze =
  `briefSnooze`. Rhythm Done = logged today; Snooze = `snoozeTo` tomorrow.
- Coming up: the next 4 days (within 8) that have a dated reminder, a credit ending, a to-do due date or a calendar item.
