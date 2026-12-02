# Daily Sports Picks

A mobile-first daily sports trivia site. Four rounds a day (NHL, NBA, NFL, Mixed), five questions each, one point per correct answer, and a spoiler-free result to paste into a group chat. An arcade shelf under the rounds adds four more ways to play: Sudden Death, Blitz, Mystery Player and Imposter, a pass-the-phone party game.

It is a static site. The browser downloads HTML, CSS, one script and one small JSON file for the day being played, plus one arcade data file when an arcade mode is opened. There is no backend, login, cookie, database, tracker or runtime API. Questions are prepared ahead of time from open datasets and committed to this repository.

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
| `npm run content:extras` | Publish the next version of the arcade data (see [The arcade](#the-arcade)). Add `-- --dry-run` to preview it and write nothing. |
| `npm run content:validate` | Check everything published against every content rule. Add `-- --summary` for the distribution tables. |
| `npm run content:verify-sources` | Re-read the cited source files and re-check every published number. Add `-- --refresh` to download them again. |
| `npm run content:import` | Rebuild `content/facts/` from the source datasets. Only needed to add a season or widen the pool. |
| `npm run preview:single` | Pack the build, its published days and the arcade data into one HTML file for demos. Not for production. |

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

With today's fact pool the generator can supply 175 more days after 2026-12-14, through 2027-06-07, before it reports a shortage (measured, not estimated; NFL passing yards runs out first, and five slots in that span take a different era than planned). Rounds of five use the pool faster than rounds of three did: the same measurement gave 324 days before the change. Importing each season when it finishes extends the supply, and so does keeping more quarterbacks per season (`POOL_DEPTH.nfl.passing_yards` in `scripts/import/config.ts`, currently 20).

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

Nothing here is live yet, so the launch batch can still be thrown away, for example to change `launchDay` or `seed` in `content/config.json`. Delete `public/data/days/*.json`, the `public/data/extras/` folder, `public/data/index.json`, `content/ledger.json` and `content/batches/*.md`, then run `npm run content:append` followed by `npm run content:extras`. With nothing else changed, this rebuilds the same files byte for byte. The launch batch was last rebuilt this way on 2026-12-02, when rounds went from three questions to five. Do not do this once the site is public: links people have shared would open different questions.

## The arcade

Four modes sit under the daily rounds. They use the same fact records and the same scoring function as the daily game, and like the rounds they keep nothing on the device.

| Mode | Link | How it plays |
|---|---|---|
| Sudden Death | `/?mode=streak` | Answer until the first miss. The first run of a visit is the day's deck, in the same order for everyone, and its result can be shared. Runs after that are reshuffled practice. |
| Blitz | `/?mode=blitz` | 30, 60 or 90 seconds on the clock, two-choice questions only. A right answer moves on after 0.45 seconds. A miss shows the answer for 1.3 seconds, so guessing costs time. Every answered question can be checked afterwards, with its source. |
| Mystery Player | `/?mode=mystery&league=nba` | One player a day in each league. You start with 100 points. Six questions cost 10, 10, 15, 20, 20 and 25 points, a wrong guess costs 10, and the fifth wrong guess ends the game. Guesses are picked from a type-ahead list, so points cannot be spent on a name that is not in the game. |
| Imposter | `/?mode=imposter` | Pass-and-play for 3 to 6 people on one phone. Each player holds their own name to see the secret word, and lets go to hide it; an imposter sees only a hint. Then one-word clues in turn, a vote, and the reveal. Two imposters need at least five players. |

Rules that hold across the arcade, each covered by tests:

- **No overlap with the day's rounds.** Sudden Death and Blitz never deal a total that appears in that day's four rounds. The Mystery Player of the day is never someone who is in them: when the player whose turn it is appears there, the turn passes to the player half a cycle away, and the fixed order carries on the next day.
- **Dated like a round.** The day is in the address from the moment a game opens. A dated link such as `/?mode=streak&day=2026-12-03` opens the same deck or the same player for everyone, and a game that has not opened yet says when it opens.
- **Results do not give answers away.** The share text carries the score and the link, never the questions, the player or the word.
- **A card is only open while its name is held.** In Imposter the word is removed from the page when the name is released, when the hold is interrupted, or when the page goes to the background. The imposter's card has the same colors and shape as everyone else's.

### Arcade data

`npm run content:extras` builds three files from `content/facts/` and publishes them together as a version, currently `public/data/extras/v1/`, which applies from 2026-12-01:

- `arcade.json`: 360 questions for Sudden Death and Blitz. Per league: 60 who-had-more, 40 higher-or-lower and 20 closest-guess. No meaning repeats inside the pool or matches a published daily question, no total is used twice, and no player appears more than four times. Blitz uses the 300 two-choice questions.
- `mystery.json`: 60 players per league, each with the answers to the six questions (position, seasons, league leads, best season, teams, initials), plus the list of names a guess can be picked from. Every answer is derived from the fact records and re-checked against them.
- `party.json`: the Imposter words with the hint an imposter sees: 40 players per league, the 94 current teams, and four groups of twelve sports terms.

A published version never changes: `content/ledger.json` stores the SHA-256 of each file, and validation fails on any edit. After importing a new season, run the command again. The new version takes over from the next day (or from `--from DAY`), and earlier dates keep the version they had. `-- --dry-run` prints the full review report (every question with its answer, every player's clues, every word and hint) and writes nothing. The report for the published version is `content/batches/extras-v1.md`.

Team names in clues and in the word list come from strict tables in `scripts/lib/teams.ts`. A team code the tables do not know stops the import instead of being guessed. NFL teams are the team a player finished each season with, and the clue says so. A "name the team" mode was not built: it would need team-level statistics, which are not imported.

## Where the numbers come from

Every number is a full regular-season total. Players traded mid-season carry their combined total, and the reveal says so when the source lists more than one team.

| League | Dataset | License | Seasons | What the import does |
|---|---|---|---|---|
| NHL | [fastRhockey player box scores](https://github.com/sportsdataverse/sportsdataverse-data/releases/tag/nhl_player_boxscores) (SportsDataverse, from NHL game data) | MIT | 2011–12 to 2025–26 | Adds up each skater's regular-season game rows. Names come from the `nhl_rosters` release. |
| NBA | [hoopR player season stats](https://github.com/sportsdataverse/sportsdataverse-data/releases/tag/espn_nba_player_season_stats) (SportsDataverse, from ESPN) | CC BY 4.0 | 2001–02 to 2025–26 | Uses season totals as published. |
| NFL | [nflverse player stats](https://github.com/nflverse/nflverse-data/releases/tag/stats_player) | CC BY 4.0 | 2011 to 2025 | Uses regular-season totals as published. |

Each record in `content/facts/` keeps the source file URL, the retrieval date, season, scope, stable player id, stat key, unit and exact value, and the team or teams the source lists for that season. The files were retrieved on 2026-12-02 (UTC). An earlier download on 2026-12-01 gave the same value for every record.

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
- League, team and player names appear only as plain text: to say whose statistics a question is about, in Mystery Player clues, and as words in the party game. No league or team logos are used, and the footer says the game is independent.
- Typefaces are Jersey 10 and Pixelify Sans, both under the SIL Open Font License, served from this site unmodified. License texts are in `src/assets/fonts/` and `public/licenses.txt`.
- The pixel artwork (icons, playing surfaces, the measuring tape) is drawn in code in this repository. The look was asked to be "something like Krillion's, pixelated"; nothing was copied from that site.
- No license has been chosen for this repository's own code.

## How it is put together

```
index.html              page shell, "How it works", credits
src/                    the site (TypeScript, no framework)
  main.ts               routing, rendering, keyboard, date pinning, UTC rollover
  views/                lineup, question sheet, result, archive, notices
  screens/              one file per playable screen: daily round, Sudden Death,
                        Blitz, Mystery Player, Imposter
  modes/                the arcade rules as plain functions: decks, streak, clock,
                        clues and points, dealing cards, result titles
  pixel.ts, sprites.ts  pixel art drawn in code: sprites from rows of characters,
                        and a small rasterizer for the playing surfaces
  art.ts, tape.ts, fx.ts  the surface drawings, the reveal graphic, confetti
  shared/               code used by both the site and the tooling:
                        catalog (leagues, stats), dates, keys, evaluate (scoring),
                        extras (arcade data shapes), rng
scripts/
  import.ts             source datasets -> content/facts
  generate.ts           preview / append
  extras.ts             publish the arcade data
  validate.ts           content rules
  verify-sources.ts     published numbers vs. cited files
  single-file.mjs       the one-file demo copy
  lib/                  generator, rotation, arcade data builders, team tables,
                        ledger, validator, report
content/
  facts/                normalized fact records (committed; no network needed after this)
  ledger.json           content history: hashes and keys of everything published
  config.json           seed, launch day, batch size
  blocklist.json        vetoes
  batches/              the review report saved with each published batch and
                        each arcade data version
public/data/
  index.json            list of published days and arcade data versions
  days/YYYY-MM-DD.json  one immutable file per day (20 questions)
  extras/v1/            arcade.json, mystery.json, party.json (immutable once published)
tests/                  unit, content and browser tests
```

How a day is built: `scripts/lib/rotation.ts` decides, from the date alone, which mechanic, stat and era each of the 20 slots gets and where the correct answer should sit. Five does not divide by three, so every round is one "single" question plus a two-by-two grid: the other two mechanics, each with the other two stats (in the Mixed round, the other two leagues). A round therefore uses every mechanic and every stat, none more than twice, never asks the same kind of question about the same stat twice, and never asks the same kind of question twice in a row. Which mechanic, stat and era is the single one changes daily, at a different phase for each league. Over any nine days every league meets every mechanic with every stat equally often; over any 27 days every era too; over any 54 days every combination of the three. Answer positions come from one continuous shuffled sequence per mechanic, so they stay close to even over any stretch of days and no single day is lopsided. `scripts/lib/generate.ts` then fills each slot from the fact pool, favoring recognizable names and close calls, under the rules above. Tuning lives in `scripts/lib/tuning.ts` and affects future dates only.

How the site behaves:

- **Links.** `/` is today. `/?day=2026-12-01&round=nba` is one exact round and is what gets shared. `/?day=2026-12-01` is one day, `/?view=archive` lists every open day. `/?mode=streak`, `blitz`, `mystery` and `imposter` open the arcade, and take `&day=` (and `&league=` for Mystery Player) the same way. Bad links, days outside coverage and days that have not opened yet get a plain message and the archive.
- **Date pinning.** A round's day is in its address from the moment it opens, so midnight UTC cannot change the questions mid-round. The home screen switches to the new day by itself and never starts yesterday's round unannounced.
- **State.** Progress lives in memory for the tab, including an arcade run and the Imposter table. Reloading starts again on the same questions. Nothing is written to the device.
- **Look.** A pixel-art system built on one 4-pixel unit: notched corners, hard shadows, sprites drawn in code, and each league shown as its playing surface. Names, numbers and questions are set in Jersey 10 and running text in Pixelify Sans. Digits inside running text are drawn with Jersey 10's block numerals, through a digits-only font face, because a game about numbers cannot have a 5 that reads as an 8. Right and wrong are always a drawn mark, a word and a border style, never color alone, and motion stops when the device asks for reduced motion.
- **Policy.** The built page carries a Content-Security-Policy that allows only its own files, so "no third-party requests" is enforced by the browser.

## Hosting

Upload `dist/`. It works at a domain root or in a sub-folder (all paths are relative).

- Let `index.html` and `data/index.json` revalidate (short or no cache). Everything under `assets/`, `data/days/` and `data/extras/` never changes and can be cached for a long time.
- `404.html` is a courtesy for hosts that use one. Its "Go to today's lineup" link points at `/`; change it if the site lives in a sub-folder.
- Sharing uses the native share sheet where there is one and the clipboard otherwise. Both need HTTPS (or localhost). On plain HTTP the result is shown selected, to copy by hand.
- There is no social preview image. Add an absolute `og:image` once the domain is known.

## The pilot

The experiment is whether people come back on their own and bring friends. The site records nothing, by design, so measure it by asking: invite about 30 testers and, after a week, ask each one how many different days they played and whether they sent a link to anyone. Three or more days, or one invite, is the signal. It is a small directional test.

## Tests

- **Unit** (`tests/unit`): UTC dates and rollover, canonical keys, scoring, links, share text and its fallbacks, round state (one answer per question, no skipped reveals), wording, the daily rotation, the three question builders across every fact in the pool, the importers' refusals, and the arcade rules: seeded decks, Sudden Death, Blitz timing, Mystery Player points, name search and the stand-in rule, Imposter dealing and vote outcomes, and result titles.
- **Content** (`tests/content`): every published question against every rule, a validator that is shown to catch each violation, and the generator run in throwaway folders: reproducible bytes, byte-for-byte schedule extension, refusal to overwrite or leave gaps, tamper detection, blocklist, shortage reports that write nothing, and a 60-day run with no repeats. For the arcade: every pool question, every mystery clue against the fact records, every party word and hint, and the rules for publishing later versions.
- **Browser** (`tests/e2e`): the production build behind a plain static server on a 360×740 phone, a 320×568 phone and a desktop. All four rounds, scoring, repeat taps, reload, color-free feedback, tape accuracy, dated and invalid links, coverage limits, UTC rollover, share and copy fallbacks, keyboard-only play with a visible focus ring, layout, no third-party requests, nothing stored in the browser, and the single-file preview copy. For the arcade: a Sudden Death streak and miss, the Blitz clock under a controlled clock, clue costs and guesses in Mystery Player, the Imposter setup limits, hold-to-look and every way a card is covered again, the vote and the reveal; then all four modes by keyboard, on both phone sizes, and from the single-file copy.

## Hand-off record

Recorded on 2026-12-02 (UTC), on the finished project.

- `npm test`: 163 passed (12 files).
- `npm run test:e2e`: 87 passed.
- `npm run content:validate`: 14 days, 280 questions, arcade data v1 with 360 questions, all rules pass.
- `npm run content:verify-sources`: all 374 published numbers match the source files downloaded on 2026-12-02 (126 NHL, 125 NBA, 123 NFL).
- Import: 5,320 fact records; 68 independent spot-check totals reproduced exactly.
- One launch-day answer per league was also checked by hand against the cited file with tools separate from this project's code (Python's csv module, awk and grep): Nathan MacKinnon 2025–26, 53 goals in 80 regular-season games (NHL); Donovan Mitchell 2025–26, 1,952 points (NBA); Jared Cook 2019, 9 receiving touchdowns (NFL). The MacKinnon total also matches NHL.com's season recap.
- The build was also served with `python3 -m http.server`, at the root and in a sub-folder. All four rounds were completed and all four arcade modes were opened and played into on a phone-sized viewport, with no failed request and nothing requested outside the folder.
- The single-file copy was opened from disk with the network blocked, in light and dark themes, and its main screens were looked at: lineup, a reveal, Sudden Death, Blitz, Mystery Player, Imposter setup and a held card. The five-question screens (progress row, result, finished-round buttons) were looked at on 360 and 320 pixel wide phones.
- The "starting over" steps above were run in a throwaway copy and rebuilt every published file byte for byte.
- A clean copy (`npm ci`, build, tests) was run from scratch.

Not verified:

- Real phones. Everything was checked in Chromium with phone-sized viewports and touch emulation. Safari on iOS in particular was not run, and neither was a real native share sheet (it was simulated).
- Hold-to-look with real fingers. The Imposter card was exercised with an emulated pointer and with the keyboard. How a long press behaves in iOS and Android browsers (callouts, text selection, a second finger on the glass, a notification arriving) was not.
- Screen readers. Roles, names, focus order and live announcements are in place and tested structurally, but no screen reader was used. Imposter is the weakest case: holding a name to look, and a card that must stay private at a shared table, were not designed around a screen reader and may not be usable with one.
- Every screen in the light theme by eye. The browser tests run in the light theme; the screens reviewed by eye were mostly dark, plus the light versions listed above.
- The licensing questions above.
