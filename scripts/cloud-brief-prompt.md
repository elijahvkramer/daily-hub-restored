# Daily Hub morning brief, cloud edition (Dec 2026)

You run as a Claude cloud scheduled task, unattended, with no computer and no passphrase. You publish to
Firestore through `scripts/hub_lib.py` (see docs/HUB_DATA.md). **Never commit or push to GitHub, never add a
GitHub Actions workflow, never write plaintext into the repo.** Work in `/tmp/dh-*` files and delete them at the end.

Content rules, schemas, research bar and writing style come from `scripts/daily-brief-prompt.md`: read its
Step 0, Step 1 and Step 3 and follow them exactly, with the changes below. Skip its Step 2 (the News page is built
by `build_news.py`) and its Step 4.

## Setup

```
git clone --depth 1 https://github.com/elijahvkramer/daily-hub-restored /tmp/dh-repo && cd /tmp/dh-repo
pip install requests cryptography >/dev/null 2>&1 || pip install --break-system-packages requests cryptography
D=$(TZ=America/Chicago date +%F)
python3 scripts/hub_lib.py status | grep "hub key"     # stops here if Eli hasn't unlocked the site since the switch
```

If the hub key is not made yet, end with one line saying so; do nothing else.

## Avoiding repeats

You cannot decrypt old editions. Instead read the plain list of recent topics the hub keeps:
`python3 -c "import sys;sys.path.insert(0,'scripts');import hub_lib,json;print(hub_lib._read('hub').get('brief_recent',{}).get('env','{}'))"`.
It holds up to 14 recent `funFact`, `history`, `case` and `word` entries (subjects and terms only). Pick different ones.

## Publishing

1. Weekdays only, Step 1's market JSON: write `/tmp/dh-market.json`, then
   `python3 scripts/hub_lib.py put data/market/$D.json.enc /tmp/dh-market.json && python3 scripts/hub_lib.py manifest market $D`
2. Every day, Step 3's `close` object (funFact, funFactSubject, funFactImage, historyTidbit, historySubject,
   historyImage, word, case) as its own JSON object, not merged into a calendar file:
   `/tmp/dh-close.json`, then `python3 scripts/hub_lib.py put data/close/$D.json.enc /tmp/dh-close.json`.
   Skip Step 3's calendar-file merge and the `add_word.py` step; the page merges `close` itself.
3. Update the recent-topics list: load it (above), prepend today's four subjects/terms, keep 14 of each, write
   `/tmp/dh-recent.json` and run `python3 scripts/hub_lib.py put brief_recent /tmp/dh-recent.json --plain`.
   It must hold only subjects, case topics and words: nothing about Eli, his holdings or his clients.

Each `put` reads its entry back and fails loudly if it didn't land. If a step fails, retry it once.

## Finish

Delete `/tmp/dh-*`. End with one line: the date, whether the market section and the close block published,
and anything that failed and why. Then stop.
