# End-to-end and production checks

Scripts that open the built site (or production) in a real browser, plus a few that need none. Nothing in `tests/` is
part of the website: the build works from an allow-list, and `tests/` is also on its forbidden list
(`scripts/public-artifact/manifest.json`).

## Running them

You need Node 24 and Google Chrome or Microsoft Edge. Playwright is not a dependency of this repository: the npm
scripts fetch a pinned version with `npx`. To use another Chromium browser, set `E2E_BROWSER` to its executable.

```sh
npm run build:public
npm run e2e:serve -- dist 8080             # leave this running, use a second terminal
npm run e2e:smoke -- http://localhost:8080
```

`e2e:serve` applies `dist/_headers`, so the enforced CSP and the cache rules are tested locally too. Redirects are not.

| Command | What it checks |
| --- | --- |
| `e2e:smoke -- <origin>` | Banner, menus, winter theme, journey, chatbot, widgets, demo; on every page: icons, fonts, console, requests |
| `e2e:csp -- <origin>` | 15 pages × desktop/touch × consent × winter: no CSP violation, console error or failed request |
| `e2e:consent -- <origin>` | No analytics request before a choice or after "Reddet"; `page_view` after "Kabul et" |
| `e2e:repeat -- <origin>` | On a second visit every content-hashed file comes from the browser cache |
| `e2e:shots -- <origin> <dir>` | Full-page screenshots of every page at 1440x900 and 390x844 |
| `e2e:diff -- <before> <after>` | Compares two screenshot folders; difference images go to `<after>-diff/` |
| `monitor:links -- <origin>` | Every link, file and `#fragment` on the sitemap's pages |
| `monitor:health` | HTTPS and certificates of all four hosts, freshness of the USD/TRY data |
| `size:check` | `dist/` against `scripts/public-artifact/size-budget.json` (`size:update` sets new limits) |
| `e2e:selftest` | Breaks a copy of `dist/` in many small ways and proves that each check above notices |

All exit with code 1 and a list of problems when something is wrong. `<origin>` can be a deploy preview.
`E2E_CONCURRENCY=2` helps on a busy computer; `PAGES=/,/pages/kvkk` limits `e2e:csp` and `e2e:shots`.

**Screenshots:** some pages, `financial-indicators` at 1440 px above all, settle in one of a few states that differ by a
one-pixel text shift, even between two runs of the same build. Before believing a difference, take the page again
from both builds (`PAGES=/pages/financial-indicators`) and see whether the states match up.

**Analytics:** these browsers cannot resolve the Google Analytics hosts (`lib/browser.mjs`), so no run ever adds a
visit to the statistics. Keep using `launch()` and `visitor()` in new scripts.

**Retries:** `e2e:smoke`, `e2e:csp` and `monitor:links` try a page load or request again, at most twice, only after a
timeout or a network error (`lib/retry.mjs` has the list). A wrong status, CSP violation, console error, exception, failed
expectation or broken link is final the first time, even if the same load also timed out. A file *inside* a page that fails
on the network is a fault too, unless the page load itself failed. Every retry is printed and listed in the job summary.

## Automatic runs

- **`production-weekly.yml`** (Mondays, or by hand): smoke check, CSP crawl and broken links on teknoify.com.
- **`production-daily.yml`** (or by hand): hosts, certificates (fails under 21 days) and USD/TRY data.
- **`public-artifact.yml`** (every pull request): unit tests, build, verification and size budget.

When a scheduled run fails, GitHub e-mails the person who last edited its schedule. GitHub also switches schedules off
in a public repository after 60 days without a commit.

**USD/TRY freshness:** the data is refreshed only on days 1-7 of each month, so it is normally up to five weeks old.
`tests/monitoring/fx-freshness.mjs` knows that schedule, weekends and Turkish public holidays. Its table of religious
holidays ends in 2030; later years get a looser limit, not a false alarm.
