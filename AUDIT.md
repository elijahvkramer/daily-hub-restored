# GitHub rules audit (2026-12-17)

GitHub blocked the original repo on 2026-11-25. Its API gives the reason only as `tos`
(Terms of Service): not a copyright (DMCA) complaint and not a leaked-secret report.
GitHub has not said which rule. This audit compares the code against GitHub's rules
and lists what most likely caused the block.

## What went against GitHub's rules

The website itself is fine. The problem was **how GitHub was used to run the site behind the scenes.**

GitHub's *Additional Product Terms* say Actions should not be used for:
- work unrelated to building, testing or publishing the repo's software, when it runs on GitHub's own servers
- anything that burdens GitHub's servers out of proportion to its benefit, such as using Actions "as a content delivery network or as part of a serverless application"

The *Acceptable Use Policies* also ban "excessive automated bulk activity". The original repo did all of these:

| # | What it did | Rule it breaks | Status here |
|---|---|---|---|
| 1 | **Calendar Refresh workflow** ran every 15 minutes, all day, every day (~96 runs/day). It pulled your Google Calendar with a service account and pushed a new commit to the repo almost every time. | Unrelated to software; excessive automated bulk activity | **Removed** (`.github/workflows/calendar-refresh.yml`) |
| 2 | **Daily Brief workflow** ran Claude on GitHub's servers every morning to research news and markets, write the briefing and commit it as data. | Unrelated to software (a content job, not a software build) | **Removed** (its prompt `.github/claude-daily-brief-prompt.md`; the workflow file itself was not recovered) |
| 3 | **To-do Intake workflow** (added after Sep 11) used the repo as a message queue: phones/sessions pushed encrypted to-do files and a workflow processed them within a minute. | "Part of a serverless application" | Not in this copy (it was never recovered). Do not rebuild it. |
| 4 | **GitHub as the site's database/CDN.** The site loaded its live data from `raw.githubusercontent.com` (code comments say this was done to get around Pages caching). The "⟳" calendar button sent you to GitHub Actions to start a run by hand. | Content delivery network / serverless use | **Removed** from `index.html` |
| 5 | **Thousands of automated data commits** (calendar, news, market, rates and sports `.enc` files rewritten over and over) piled up in the history. | Undue strain on GitHub's servers | This repo starts with a fresh history |

Items 1–3 are the most likely triggers: GitHub watches Actions usage and names
"repository disabling" as a penalty for this kind of misuse.

## Checked and *not* the cause

- **The API key.** The only key in the code is the Firebase web `apiKey` in `index.html`.
  Firebase web keys are meant to be public, and GitHub's secret scanning only warns about
  them. It doesn't block repos for them. (Still worth adding an HTTP-referrer restriction in
  Google Cloud Console and keeping Firestore rules locked to your sign-in.)
- **Encrypted data files.** Allowed, but they were part of the commit flood (item 5).
- **Links to outside games** (Worldle, Globle, Costcodle and others). These are only links, so they're fine.

## Not GitHub's rules, but risky

- The site gets Yahoo Finance prices through public CORS proxies (`api.allorigins.win`,
  a `workers.dev` proxy). Yahoo's terms don't allow scraping, and those proxies can disappear without notice.
- The news scripts pull article photos from publishers' pages. Showing them can raise
  copyright complaints. That would be a separate DMCA issue, not this block.

## What this means for the site

With the workflows gone, nothing updates the calendar, news, market brief, rates or
sports data automatically any more. Those pages will show the last data saved in `data/`.
Everything that runs in your browser still works: weather, games, the Firestore to-do
list and themes. To bring the automatic updates back safely, run the same scripts somewhere
built for scheduled jobs (a Cowork/Claude scheduled task, a Cloudflare Worker cron, Google
Cloud Scheduler) and store the data there or in Firestore, not by committing to GitHub.
