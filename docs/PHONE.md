# Phone layout and the phone PIN (Dec 28, 2026)

Code: `phone.js`, loaded before the main script in `index.html`.

## Tabs
The tab row under the header (820px and narrower) has Today, Reminders, News, Budget, Health, Games and **More**.
More holds Portfolio, Weather and Friends. It was a fixed bottom bar until Dec 28, 2026: on Eli's iPhone it opened off screen in the Claude app until
he scrolled to the end. Keep phone navigation and sheets anchored to the top.
Under 520px the top bar drops the "Daily Hub" wordmark text and moves
Lock into More, so date, search, Brief and Theme stay on screen. A new tab needs a place in the bar or in `EXTRA`.

## The phone PIN (4 digits)
Eli asked for it, any digits, strength not a concern (Dec 28, 2026). Set, change or turn off under More on a phone;
the computer keeps the typed passphrase.

**Why it lives in the database:** the Hub runs in a frame from another site inside Claude, and WebKit keeps such a
frame's localStorage and IndexedDB in memory only (webkit.org/tracking-prevention), so nothing saved on the iPhone
survives closing the app. A first PIN kept there failed on Eli's iPhone. Don't build device-side memory again.

`pin/phone` holds {salt, iv, ct, tries}: the passphrase sealed with AES-GCM under PBKDF2(PIN, 600k). Five wrong
PINs, "Turn off PIN" or a changed passphrase delete it. **It is only as strong as four digits: anyone who can read
the database can try all 10,000.** The setup screen says so. Claude sessions must never read, copy, back up or print
`pin/phone`; no job needs it.

"Remember me" is hidden on iPhone and iPad for the same storage reason.

## Phone notes
`diag/phone` in the artifact database holds the last 10 phone opens (screen sizes, visible part of the frame,
and `mark`: null means the previous open's saved data was gone). Read it with db_get before changing this again.
