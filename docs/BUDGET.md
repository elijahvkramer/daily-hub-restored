# Budget tab

`budget/store.js` encrypted record, synced in Firestore `friends/main` field `budget` (the rules allow no other document).
`budget/engine.js` all money logic, pure. `budget/ui.js` + `budget.css` screens. `budget/demo.js` sample data, never saved.
Tests: `node scripts/test_budget.js`. After changing any file bump `?v=` in index.html and sw.js, and `VERSION` in sw.js.

- Money is whole cents, positive = out. Kinds: `s` spending (refund = negative), `i` income, `t` own transfer.
- Card payments and own transfers never count as spending. A Venmo or Cash App line on a bank statement counts until that app's own history covers the date.
- Category order: set by hand, merchant rule, engine's merchant list, the bank's own category, "Needs a category".
- Month in progress is compared through its latest day. Year over year uses only months both years have.
- Transaction ids come from the line itself, so importing a file twice adds nothing.
- Never store or log full account numbers; `mask()` cuts them.

Adding a statement from a chat: see the top of `scripts/budget_seal.py`. Never commit the plain JSON.

## Bills, loans and richer imports
- `bill/<id>` {n, a, every, on, c, mk, no, only}: reminders shown in Coming up, Trends and Plan. They never count as spending. `mk` replaces the guessed recurring charge for that merchant.
- `loan/<id>` {n, bal, at, pay, mk}: balance on a date; imported payments after that date bring it down.
- `rule/<merchant>` can also hold `n` (nicer name) and `end` (stopped after this date, so no longer shown as recurring).
- Sealed files may carry per-row overrides and an `extra` block. See the top of `scripts/budget_seal.py`.
