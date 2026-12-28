# Phone layout and the phone PIN (Dec 28, 2026)

Code: `phone.js`, loaded before the main script in `index.html`.

## Tabs
The bottom bar (820px and narrower) has Today, Reminders, News, Budget, Health, Games and **More**.
More holds Portfolio, Weather and Friends. Under 520px the top bar drops the "Daily Hub" wordmark text and moves
Lock into More, so date, search, Brief and Theme stay on screen. A new tab needs a place in the bar or in `EXTRA`.

## PIN
Phones only (iPhone or Android phone). The computer keeps the typed passphrase.

- Set, change or turn off under More, from an unlocked hub.
- Stored: the passphrase sealed with PBKDF2(PIN, 600k), then sealed again with a non-extractable AES key kept in
  IndexedDB. The PIN itself is never stored. Setting a PIN deletes the "Remember me" copy.
- Five wrong PINs erase the sealed copy; the passphrase is needed. A changed passphrase also drops the PIN.
- Lock keeps the PIN.

Limit: six digits are only a million guesses. The five-try limit is enforced by this page, so someone who copied
the phone's stored data (or could run code on this page) is not held back by it. The passphrase is the strong lock.
If the Claude app or iOS clears the page's storage, the PIN is gone and the passphrase works as before.

Face ID was removed: Claude's app blocks passkeys inside an artifact.
