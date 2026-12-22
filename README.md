# Daily AI/ML job finder

Searches AI/ML jobs in India, UAE, Australia, Netherlands, Luxembourg, UK, Singapore, Finland and Sweden, matches each one
against your profile, and keeps an Excel tracker in a Google Drive folder.

## What it produces (folder set by `trackerDir` in `config.json`)
- `daily/Jobs DATE.xlsx` - every job you have not applied to yet, one tab per country, new ones marked NEW, full job description included.
  Jobs you skip are repeated in the next days' files for 30 days.
- `Job Tracker.xlsx` - Dashboard + Applications. Set Status to "Applied" in a daily file; at the next run the job moves here.
  Update Screening / Interview / Offer / Rejected in this file.
- `Run status.txt` - which sources worked or failed on the last run.

## Sources (add more without code)
- `sources.json`: any JSON API (declarative), plus browser sources (Indeed, Wellfound, Instahyre) read in a real Chrome window.
- `src/sources/plugins/`: code plugins (Hacker News "Who is hiring", Y Combinator company list).
- Company career pages (Greenhouse / Lever / Ashby) from `data/companies-seed.json` + feeds learned from the UK Home Office and
  Dutch IND visa-sponsor registers.

## Matching (`profile.json`)
Hard rules: too much experience, "no sponsorship / right to work required" outside India, principal/director titles, PhD required.
Then a skill-based fit score from your CV. Edit the file to change any rule.

## Setup
```
npm install
copy .env.example .env     # fill in keys (all optional except email if you turn it on)
npm run setup-browser      # once: pass Indeed's "are you human" check in the opened Chrome, then close it
node src/main.js           # full run
node src/main.js --no-browser --no-details   # quick run, APIs and company pages only
node src/rebuild.js        # re-apply your edits and rewrite the files without searching
```
Email is off by default (`sendEmail` in `config.json`). Never commit `.env` or `data/chrome-profile` (both are git-ignored).

## Notes
- Browser sources need a visible Chrome window, so the run only works on your PC (not on GitHub Actions).
- Keep the Excel files as .xlsx (do not convert to Google Sheets) and close them before a run.
