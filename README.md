# Daily Sports Picks

A mobile-first daily sports trivia site. Four rounds a day (NHL, NBA, NFL, Mixed), three questions each, one point per correct answer, and a spoiler-free result to paste into a group chat.

It is a static site. The browser downloads HTML, CSS, one script and one small JSON file for the day being played. There is no backend, login, cookie, database, tracker or runtime API. Questions are prepared ahead of time from open datasets and committed to this repository.

## Commands

All of these were run at hand-off (see [Hand-off record](#hand-off-record)).

| Command | What it does |
|---|---|
| `npm ci` | Install dependencies. Node 20.11 or newer. |
| `npm run dev` | Local dev server with hot reload. |
| `npm run build` | Type-check, then write the production site to `dist/`. |
| `npm run serve` | Serve `dist/` with a deliberately plain static server on port 4173. |
| `npm test` | Unit and content tests (Vitest). No network needed. |
| `npm run test:e2e` | Build, then run the browser tests (Playwright, Chromium) against `dist/`. First time: `npx playwright install chromium`. |
| `npm run check` | Both test suites. |
| `npm run content:preview -- --days 14` | Show the next batch of questions and its distribution. Writes nothing. |
| `npm run content:append -- --days 14` | Publish the next batch. |
| `npm run content:validate` | Check everything published against every content rule. Add `-- --summary` for the distribution tables. |
| `npm run content:verify-sources` | Re-read the cited source files and re-check every published number. Add `-- --refresh` to download them again. |
| `npm run content:import` | Rebuild `content/facts/` from the source datasets. Only needed to add a season or widen the pool. |
| `npm run preview:single` | Pack the build and its published days into one HTML file for demos. Not for production. |

To deploy, upload the contents of `dist/` to any static file host.

## Publishing the next batch

Coverage currently ends **2026-12-14 (UTC)**. Days are UTC calendar dates and a new lineup opens at 00:00 UTC.

1. **Preview.** `npm run content:preview -- --days 14`
   The report lists every question with its answer, then shows how the batch is distributed: league by mechanic, stat by mechanic, eras, where the correct answer sits, how close the calls are, the most used players, and how much of each fact pool the batch uses. Read the preview; it takes a couple of minutes.
2. **Veto anything you do not like.** Add it to `content/blocklist.json` and preview again. The replacement is chosen automatically.
   - `players`: `"nfl:00-0033536"` never asks about that player
   - `facts`: `"nhl|goals|regular|2024|8479318"` never uses that one total
   - `keys`: the `key` of a specific question, to veto one exact matchup
3. **Publish.** `npm run content:append -- --days 14`
   A preview shows exactly what append will write: the output depends only on the facts, the ledger, the blocklist, the seed and the dates. Append writes the new day files, updates `public/data/index.json` and `content/ledger.json`, and saves the report under `content/batches/`.
4. **Check and ship.** `npm run check`, commit, then deploy `dist/`.

`--start` is worked out for you (the day after the last published date). Append refuses to regenerate a published date, to leave a gap, or to overwrite a file.

With today's fact pool the generator can supply 324 more days after 2026-12-14, through 2027-11-03, before it reports a shortage (measured, not estimated; NFL passing yards runs out first). Importing each season when it finishes extends that.

### What can never happen

These rules are enforced by the generator, re-checked by `content:validate`, and covered by tests. If they cannot all be met, generation stops with a shortage report and writes nothing.

- **One meaning, once.** Every question has a canonical key built from league, stat, scope, season and the sorted player ids. A reversed pair, a reworded prompt, a different benchmark or reshuffled options all share one key, and a key is used once, ever.
- **No fact twice in a day.** A player's total for a season and stat appears in at most one question per day. A player appears at most once per day.
- **Matchup cooldown.** The same two players cannot meet again for seven days, even on a different stat.
- **One correct answer, from the numbers.** Totals in a comparison are never equal, a benchmark never equals the total, and exactly one guess option is closest, by a clear margin. No file stores "the answer"; the generator, the validator and the browser all compute it with the same function (`src/shared/evaluate.ts`).
- **Published days never change.** `content/ledger.json` stores the SHA-256 of every published day file. Any later edit fails validation and blocks the next append. New dates are a pure function of their own date plus history, so appending never reshuffles an earlier day, and a date gets the same lineup whether it was generated in one batch or two.

Era, answer position and "a different season for each of a league's questions that day" are preferences. If one has to give, the report says so.

### Adding a season or widening the pool

Seasons are an explicit allowlist in `scripts/import/config.ts`. Add one line for the finished season, then run `npm run content:import` and `npm test`.

The import refuses to guess:

- A season is rejected unless its regular season is over on the day the file is downloaded (`overAfter`). For a brand-new season, set `overAfter` to the date of the last regular-season game.
- An NHL season is rejected unless the file contains exactly the expected number of regular-season games (`games`). The published 2026–27 schedule has 1,344 (84 per team, up from 82), so use `games: 1344` when you add that season.
- Every import must reproduce the independently recorded totals in `scripts/import/golden.ts` exactly.
- Two different players with the same name in one season's pool, a player with two totals for one stat, postseason rows, or a missing name all stop the import.

`POOL_DEPTH` in the same file controls how many players are kept per league, season and stat.

Published questions are never rewritten by an import. If a source later corrects a number, the import lists the change so you can decide what to do.

### Before launch only: starting over

Nothing here is live yet, so the launch batch can still be thrown away, for example to change `launchDay` or `seed` in `content/config.json`. Delete `public/data/days/*.json`, `public/data/index.json`, `content/ledger.json` and `content/batches/*.md`, then run `npm run content:append`. Do not do this once the site is public: links people have shared would open different questions.

## Where the numbers come from

Every number is a full regular-season total. Players traded mid-season carry their combined total, and the reveal says so when the source lists more than one team.

| League | Dataset | License | Seasons | What the import does |
|---|---|---|---|---|
| NHL | [fastRhockey player box scores](https://github.com/sportsdataverse/sportsdataverse-data/releases/tag/nhl_player_boxscores) (SportsDataverse, from NHL game data) | MIT | 2011–12 to 2025–26 | Adds up each skater's regular-season game rows. Names come from the `nhl_rosters` release. |
| NBA | [hoopR player season stats](https://github.com/sportsdataverse/sportsdataverse-data/releases/tag/espn_nba_player_season_stats) (SportsDataverse, from ESPN) | CC BY 4.0 | 2001–02 to 2025–26 | Uses season totals as published. |
| NFL | [nflverse player stats](https://github.com/nflverse/nflverse-data/releases/tag/stats_player) | CC BY 4.0 | 2011 to 2025 | Uses regular-season totals as published. |

Each record in `content/facts/` keeps the source file URL, the retrieval date, season, scope, stable player id, stat key, unit and exact value. The files were retrieved on 2026-12-01.

Seasons left out on purpose:

- **NHL 2009–10 and 2010–11.** Each file is one regular-season game short (1,229 of 1,230), so summed totals could be wrong.
- **NFL before 2011.** In my spot checks the files disagree with the official record: games are missing in 1999 and 2000, and league-leading totals are a few yards off in 2003, 2006, 2008 and 2010.
- **NBA before 2001–02.** The files list only part of the league.
- **Seasons in progress** (2026–27 NHL and NBA, 2026 NFL).

Shortened seasons are labeled in the question, for example "2012–13 NHL regular season (48 games per team)".

### Licensing notes

I am not a lawyer; treat this as an engineer's summary and have it reviewed before charging money.

- The CC BY 4.0 datasets require credit, a link to the license and a note of changes. The site does this in "How it works" and in `public/licenses.txt`, and every revealed answer links to its dataset.
- The MIT-licensed NHL dataset requires its copyright and permission notice to travel with copies. It is in `public/licenses.txt`.
- These licenses come from the dataset publishers. The numbers originate with the leagues (via NHL game data, ESPN and NFL play-by-play). The publishers' licenses do not speak for those upstream owners. That is the main open question for a paid product.
- League names appear only to say whose statistics a question is about. No league or team logos are used, and the footer says the game is independent.
- Typefaces are League Gothic and Libre Franklin, both under the SIL Open Font License, served from this site. License texts are in `src/assets/fonts/` and `public/licenses.txt`.
- No license has been chosen for this repository's own code.

## How it is put together

```
index.html              page shell, "How it works", credits
src/                    the site (TypeScript, no framework)
  main.ts               routing, rendering, keyboard, date pinning, UTC rollover
  views/                lineup, round, result, archive, notices
  tape.ts, art.ts       the reveal graphic and the playing-surface drawings
  shared/               code used by both the site and the tooling:
                        catalog (leagues, stats), dates, keys, evaluate (scoring)
scripts/
  import.ts             source datasets -> content/facts
  generate.ts           preview / append
  validate.ts           content rules
  verify-sources.ts     published numbers vs. cited files
  lib/                  generator, rotation, ledger, validator, report
content/
  facts/                normalized fact records (committed; no network needed after this)
  ledger.json           content history: hashes and keys of everything published
  config.json           seed, launch day, batch size
  blocklist.json        vetoes
  batches/              the review report saved with each published batch
public/data/
  index.json            list of published days
  days/YYYY-MM-DD.json  one immutable file per day (12 questions)
tests/                  unit, content and browser tests
```

How a day is built: `scripts/lib/rotation.ts` decides, from the date alone, which mechanic, stat and era each of the 12 slots gets and where the correct answer should sit. Every round uses all three mechanics; their order, and which league gets which mechanic in the Mixed round, change daily. Over any 18 days every league meets every mechanic, stat and era equally often. `scripts/lib/generate.ts` then fills each slot from the fact pool, favoring recognizable names and close calls, under the rules above. Tuning lives in `scripts/lib/tuning.ts` and affects future dates only.

How the site behaves:

- **Links.** `/` is today. `/?day=2026-12-01&round=nba` is one exact round and is what gets shared. `/?day=2026-12-01` is one day, `/?view=archive` lists every open day. Bad links, days outside coverage and days that have not opened yet get a plain message and the archive.
- **Date pinning.** A round's day is in its address from the moment it opens, so midnight UTC cannot change the questions mid-round. The home screen switches to the new day by itself and never starts yesterday's round unannounced.
- **State.** Progress lives in memory for the tab. Reloading starts the round again on the same questions. Nothing is written to the device.
- **Policy.** The built page carries a Content-Security-Policy that allows only its own files, so "no third-party requests" is enforced by the browser.

## Hosting

Upload `dist/`. It works at a domain root or in a sub-folder (all paths are relative).

- Let `index.html` and `data/index.json` revalidate (short or no cache). Everything under `assets/` and `data/days/` never changes and can be cached for a long time.
- `404.html` is a courtesy for hosts that use one. Its "Go to today's lineup" link points at `/`; change it if the site lives in a sub-folder.
- Sharing uses the native share sheet where there is one and the clipboard otherwise. Both need HTTPS (or localhost). On plain HTTP the result is shown selected, to copy by hand.
- There is no social preview image. Add an absolute `og:image` once the domain is known.

## The pilot

The experiment is whether people come back on their own and bring friends. The site records nothing, by design, so measure it by asking: invite about 30 testers and, after a week, ask each one how many different days they played and whether they sent a link to anyone. Three or more days, or one invite, is the signal. It is a small directional test.

## Tests

- **Unit** (`tests/unit`): UTC dates and rollover, canonical keys, scoring, links, share text and its fallbacks, round state (one answer per question, no skipped reveals), wording, the daily rotation, the three question builders across every fact in the pool, and the importers' refusals.
- **Content** (`tests/content`): every published question against every rule, a validator that is shown to catch each violation, and the generator run in throwaway folders: reproducible bytes, byte-for-byte schedule extension, refusal to overwrite or leave gaps, tamper detection, blocklist, shortage reports that write nothing, and a 60-day run with no repeats.
- **Browser** (`tests/e2e`): the production build behind a plain static server on a 360×740 phone, a 320×568 phone and a desktop. All four rounds, scoring, repeat taps, reload, color-free feedback, tape accuracy, dated and invalid links, coverage limits, UTC rollover, share and copy fallbacks, keyboard-only play with a visible focus ring, layout, no third-party requests, nothing stored in the browser, and the single-file preview copy.

## Hand-off record

Recorded on 2026-12-01.

- `npm test`: 114 passed (10 files).
- `npm run test:e2e`: 64 passed.
- `npm run content:validate`: 14 days, 168 questions, all rules pass.
- `npm run content:verify-sources -- --refresh`: all 224 published numbers match freshly downloaded source files (74 NHL, 74 NBA, 76 NFL).
- Import: 5,320 fact records; 68 independent spot-check totals reproduced exactly.
- One answer per league was also checked by hand against the cited file with separate tools: Nikita Kucherov 2025–26, 130 points (NHL); Giannis Antetokounmpo 2,014 and Khris Middleton 1,652 points in 2017–18 (NBA); Mike Evans 13 and CeeDee Lamb 12 receiving touchdowns in 2023 (NFL). The Kucherov total also matches independent season reports.
- The build was also served with `python3 -m http.server`, at the root and in a sub-folder, and all four rounds were completed on a phone-sized viewport.
- A clean copy (`npm ci`, build, tests) was run from scratch.

Not verified:

- Real phones. Everything was checked in Chromium with phone-sized viewports and touch emulation. Safari on iOS in particular was not run, and neither was a real native share sheet (it was simulated).
- Screen readers. Roles, names, focus order and live announcements are in place and tested structurally, but no screen reader was used.
- The licensing questions above.
