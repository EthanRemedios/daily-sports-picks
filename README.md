# The Daily Tally

A mobile-first daily sports trivia site, live at **thedailytally.dev**. Six games:

- **Daily**: Stat Line (name the player from a season's numbers), Rare Finds (open questions where the rarer right answer scores more) and Nameplate (spell the surname). Each is played with a **pick**: a league (all three, NHL, NBA or NFL) and a span of seasons (every season on file, the last 10 or the last 5). Everyone who makes the same pick on the same day gets the same puzzle (see [Picks](#picks)), and every result can be shared without giving anything away.
- **Party**: Big Board (a category board with rows worth 100 to 300 or 500, for teams with a host), Imposter and Closest Wins, all played by passing one phone around.

On today's lineup these are two tabs, Daily and Party, and the lineup comes back on the tab the last game was opened from. A streak counts the days in a row you finished a daily game, and a record book keeps your results.

Retired on 2026-12-03, before anyone but the owner had played them: the four daily rounds of five questions, the themed special, Deep Cuts, Squads, Blind Rank, Bust, Sudden Death, Blitz, Mystery Player and the packs. Links to the days published with rounds (2026-12-01 to 2026-12-14) still open and play; a link to a retired game says it has been retired. Their published data stays in the repository, unchanged, because published versions are immutable and validated as a whole.

It is a static site. The browser downloads HTML, CSS, one script and two small index files, plus one data file when a game is opened. There is no backend, login, cookie, database, tracker or runtime API. Questions and puzzles are prepared ahead of time from open datasets and committed to this repository. The only thing kept anywhere is the player's own results, in their own browser (see [What is saved on the device](#what-is-saved-on-the-device)).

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
| `npm run content:people` | Rebuild `content/people/` (every season line of every player in the fact pool, plus colleges, birthplaces and drafts) from the source datasets. Run after `content:import`. |
| `npm run content:daily` | Publish a new version of the daily games' lists, one per game per pick, and the Big Board question bank (see [Picks](#picks)). Add `-- --dry-run` to see the list lengths and write nothing, or `-- --id d1` to rebuild a published version and check it is unchanged. |
| `npm run content:preview` / `content:append` | The retired four rounds' generator. Kept because the published days are validated against it; nothing needs publishing with it any more. |
| `npm run content:extras` | Publish the next version of the arcade and daily-game data (see [Arcade and daily-game data](#arcade-and-daily-game-data)). Add `-- --dry-run` to preview it and write nothing. |
| `npm run content:validate` | Check everything published against every content rule. Add `-- --summary` for the distribution tables. |
| `npm run content:verify-sources` | Re-read the cited source files and re-check every published number. Add `-- --refresh` to download them again. |
| `npm run content:import` | Rebuild `content/facts/` from the source datasets. Only needed to add a season or widen the pool. |
| `npm run preview:single` | Pack the build, its published days and the arcade and daily-game data into one HTML file for demos. Not for production. |

To deploy, upload the contents of `dist/` to any static file host.

## The retired rounds' generator

The four daily rounds are retired and nothing below has to be run to keep the site going: the daily games come round on their own (see [Picks](#picks)). This section is kept as a record of how the published round days (2026-12-01 to 2026-12-14) were made, and because `content:validate` still checks them. Days are UTC calendar dates and a new lineup opens at 00:00 UTC.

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

Nothing here is live yet, so the launch batch can still be thrown away, for example to change `launchDay` or `seed` in `content/config.json`. Delete `public/data/days/*.json`, the `public/data/extras/` folder, `public/data/index.json`, `content/ledger.json` and `content/batches/*.md`, then run `npm run content:extras` followed by `npm run content:append` (in that order: the rounds are generated around the games, see [Nothing repeats](#nothing-repeats)). With nothing else changed, this rebuilds the same files byte for byte. The launch batch was last rebuilt this way on 2026-12-02, before the site went public, so that no game ever repeats inside a cycle (see [Nothing repeats](#nothing-repeats)). Do not do this once the site is public: links people have shared would open different questions.

## Today's games

Three cards make up the day. Each is one puzzle a day per pick, dated in its link, saved move by move, and shared without giving anything away. Links carry the pick: `/?mode=statline&league=nba&span=10&day=2026-12-03`. A link without one opens the pick last used for that game on the device, or all leagues and every season.

| Game | Link | How it plays |
|---|---|---|
| Stat Line | `/?mode=statline` | One player's season, numbers only: games and the three or four numbers that matter for his position (NHL G, A, P; NBA PTS, REB, AST, 3PM; QB pass yards, TDs, INTs, rush yards; RB carries, yards, TDs, catches; WR/TE catches, yards, TDs, targets). Name him in six guesses, picked from a type-ahead list. Each miss opens one more clue: another season, position, team that season, school or birthplace, draft, seasons on file; initials always last. 6 points for the first guess down to 1 for the sixth. |
| Rare Finds | `/?mode=rare` | Seven open prompts a day, 25 seconds each: "Name an NHL player with 40 or more goals in 2018–19", sometimes narrowed by team, birthplace or school. Any right answer scores, by how well known the player is among the right answers: Common 10, Uncommon 25, Rare 50, Deep cut 100 (the best-known 40%, the next 30%, the next 20%, the last 10%). A wrong name costs only time. The clock is saved, so a reload never buys time. After each prompt, the most common and the rarest answers are shown. |
| Nameplate | `/?mode=nameplate` | Spell a player's surname in six guesses. Each letter is marked right place, wrong place or not in the name, and every miss opens a clue: position, seasons, teams, best season, first name. |

What holds, each covered by tests:

- **Every Stat Line number is a published total.** Each line comes from the same season files as the fact records, and a test checks that every fact record matches its player's line. NHL plus/minus is left out because summing it from box scores does not always match the official figure.
- **No right answer is ever rejected in Rare Finds.** A prompt's threshold is always above the lowest total the fact pool keeps in every season it covers, so every player who reaches it is in the pool. A test recomputes every prompt's answers from the fact records.
- **Off-the-field facts are only what the sources say.** NFL colleges and drafts (nflverse), NBA schools (nba_stats_rosters, matched by name; a name that matches two schools or two birthdays is left out) and NBA birthplaces for current rosters only (espn_nba_rosters), NHL birthplaces (TidyTuesday, from the NHL's own data). There are no NHL colleges or drafts and no NFL hometowns in these sources, so those clues do not exist.
- **Each pick has its own list.** The lists are in `public/data/daily/d1/<game>/<league>-<span>.json`, and a date's puzzle is its place in the list counted from the day the version took over. A list starts again when it runs out (see [Picks](#picks)).

### The reveal

After an answer, the reveal says more than right or wrong. Where the question's total was one of the ten best that season, a line says so ("That was the 3rd-most goals in the NHL that season"). The place is stored with each question when it is generated, checked by validation against the fact records, and worded by position for the NFL, where rushing and receiving totals are kept per position ("among running backs"). A result decided by under three percent is tagged a photo finish, an exact closest-guess a bullseye, and two or more right answers in a row are counted.

Motion is decoration on top of words that are already on screen: the verdict lands, totals count up, a finished card gets its corner flag, and the best results get confetti. The page text never changes while a number counts, so nothing shifts, and all of it is off when the device asks for reduced motion.

## Party games

| Game | Link | How it plays |
|---|---|---|
| Big Board | `/?mode=grid` | For 2 to 4 teams and a host on one phone. Four categories drawn from seven (Campus, Born in, League leaders, Whose line?, Jerseys, Draft day, Who had more?), and three rows worth 100 to 300 or five rows worth 100 to 500. A team picks a square, the host reads the question, shows the answer and taps the team that got it, or nobody. The bank is `public/data/daily/d1/grid.json`: up to 150 questions per category, in five levels by how well known the player is; a 3-row board uses levels 1, 3 and 5. A new board is dealt every game. |
| Imposter | `/?mode=imposter` | Pass-and-play for 3 to 6 people. Each player holds their own name to see the secret word, and lets go to hide it; an imposter sees only a hint. Then one-word clues in turn, a vote, and the reveal. Two imposters need at least five players. |
| Closest Wins | `/?mode=closest` | For 2 to 6 people, over 3, 5 or 7 rounds. Everyone guesses the same number in secret, one player's total in one season. The closest guess takes a point, equally close guesses each take one, and an exact guess takes two. |

Party games keep nothing at all: a table lasts as long as the tab. A card in Imposter is only open while its name is held.

## What is saved on the device

The original brief ruled out any state kept in the browser. That rule was dropped at the owner's request when streaks and records were added, because neither can exist without it. What replaced it:

- **One entry in local storage**, under the key `dsp.v1`, written by `src/store.ts` and nothing else. No cookies, no session storage, no IndexedDB, no service worker. A browser test fails if the bundle touches any other storage or mentions `localStorage` more than once.
- **What is in it**: per day, the answers given and the result of each round and game; totals per game (played, best, perfect scores); the days that count towards the streak; which pack sets have been played. Nothing identifies anyone, and none of it is ever sent anywhere: there is nowhere to send it.
- **What it does**: a round or game left half played carries on after a reload instead of starting over, a finished one opens on its result, the lineup shows what is done, and the streak and the record book (`/?view=records`) work.
- **A day counts** towards the streak when any of its rounds or games is finished on its own date. A lineup played late is recorded but does not count.
- **Housekeeping**: day-by-day detail is dropped after 120 days; totals and the best streak stay.
- **Erasing**: the record book has an "Erase everything saved here" button, with a second tap to confirm.
- **When storage is refused** (some private windows and embedded previews), the game keeps everything in memory for the visit and says so in the record book.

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
- League, team and player names appear only as plain text: to say whose statistics a question is about, in Stat Line clues and Big Board questions, and as words in the party game. No league or team logos are used, and the footer says the game is independent.
- Typefaces are Jersey 10 and Pixelify Sans, both under the SIL Open Font License, served from this site unmodified. License texts are in `src/assets/fonts/` and `public/licenses.txt`.
- The pixel artwork (icons, playing surfaces, the measuring tape) is drawn in code in this repository. The look was asked to be "something like Krillion's, pixelated"; nothing was copied from that site.
- No license has been chosen for this repository's own code.

## How it is put together

```
index.html              page shell, "How it works", credits
src/                    the site (TypeScript, no framework)
  main.ts               routing, rendering, keyboard, date pinning, UTC rollover
  store.ts              everything kept on the device, in one local storage entry
  celebrate.ts          records a finished game; streak and personal-best news
  views/                lineup, pick bar, question sheet, result, record book,
                        archive, notices
  screens/              one file per playable screen: Stat Line, Rare Finds,
                        Nameplate, Big Board, Imposter, Closest Wins, and the old
                        daily round (for old links)
  modes/                the rules of every game as plain functions, testable
                        without a browser
  pixel.ts, sprites.ts  pixel art drawn in code: sprites from rows of characters,
                        and a small rasterizer for the playing surfaces
  art.ts, tape.ts, fx.ts  the surface drawings, the reveal graphic, confetti,
                        counting numbers
  shared/               code used by both the site and the tooling:
                        catalog (leagues, stats), dates, keys, evaluate (scoring),
                        extras and games (data shapes and shared rules), packs
                        (themes, sets, specials), rng
scripts/
  import.ts             source datasets -> content/facts
  generate.ts           preview / append
  extras.ts             publish the arcade and daily-game data
  validate.ts           content rules
  verify-sources.ts     published numbers vs. cited files
  single-file.mjs       the one-file demo copy
  lib/                  generator, rotation, arcade data builders, daily-game
                        builders and checks (games.ts), team tables, ledger,
                        validator, report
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
  extras/v1/            arcade, mystery, party, cuts, squads, rank, bust and
                        nameplate .json (immutable once published)
tests/                  unit, content and browser tests
```

How a day is built: `scripts/lib/rotation.ts` decides, from the date alone, which mechanic, stat and era each of the 20 slots gets and where the correct answer should sit. Five does not divide by three, so every round is one "single" question plus a two-by-two grid: the other two mechanics, each with the other two stats (in the Mixed round, the other two leagues). A round therefore uses every mechanic and every stat, none more than twice, never asks the same kind of question about the same stat twice, and never asks the same kind of question twice in a row. Which mechanic, stat and era is the single one changes daily, at a different phase for each league. Over any nine days every league meets every mechanic with every stat equally often; over any 27 days every era too; over any 54 days every combination of the three. Answer positions come from one continuous shuffled sequence per mechanic, so they stay close to even over any stretch of days and no single day is lopsided. `scripts/lib/generate.ts` then fills each slot from the fact pool, favoring recognizable names and close calls, under the rules above. Tuning lives in `scripts/lib/tuning.ts` and affects future dates only.

How the site behaves:

- **Links.** `/` is today. `/?mode=statline&league=nba&span=10&day=2026-12-03` is one exact daily puzzle and is what gets shared; `rare` and `nameplate` work the same way. `imposter`, `closest` and `grid` have no date or pick. `/?day=2026-12-01` is one day, `/?view=archive` lists every open day and `/?view=records` is the record book. Old round links (`/?day=2026-12-01&round=nba`) still play for the days that had rounds. Bad links, retired games, days before launch and days that have not opened yet get a plain message.
- **Date pinning.** A round's day is in its address from the moment it opens, so midnight UTC cannot change the questions mid-round. The home screen switches to the new day by itself and never starts yesterday's round unannounced.
- **State.** The daily games (and old rounds) are saved move by move, Rare Finds with the start of each prompt's clock (see [What is saved on the device](#what-is-saved-on-the-device)). Party tables live in memory for the tab.
- **Look.** A pixel-art system built on one 4-pixel unit: notched corners, hard shadows, sprites drawn in code, and each league shown as its playing surface. Names, numbers and questions are set in Jersey 10 and running text in Pixelify Sans. Digits inside running text are drawn with Jersey 10's block numerals, through a digits-only font face, because a game about numbers cannot have a 5 that reads as an 8. Right and wrong are always a drawn mark, a word and a border style, never color alone. Motion only ever moves things up and down or in place, so nothing is pushed past the edge of a narrow screen, and it stops when the device asks for reduced motion.
- **Policy.** The built page carries a Content-Security-Policy that allows only its own files, so "no third-party requests" is enforced by the browser.

## Picks

A pick is a league (`all`, `nhl`, `nba`, `nfl`) and a span of seasons (`all`, `10`, `5`, counted back from the latest season on file per league): twelve picks in all. `npm run content:daily` builds each game's list for each pick from only the records that pick covers (`scripts/lib/daily.ts`, `statline.ts`, `rare.ts`). Stat Line clues always describe the whole career on file, even when the player was chosen from the last five seasons.

Results, saved progress and records are kept per pick (`statline@nhl-5`; the default pick keeps the plain name, `statline`), so two picks of one game are two puzzles. A game finished with any pick counts for the day's card and the streak. The record book lists each pick played separately. The share text names the pick on its first line, and its link opens that exact pick.

Days per list in version d1, before a list starts again:

| Pick | Stat Line | Rare Finds | Nameplate |
|---|---|---|---|
| all leagues, every season | 90 | 51 | 90 |
| all leagues, last 10 | 90 | 27 | 90 |
| all leagues, last 5 | 90 | 15 | 90 |
| NHL, every season | 90 | 13 | 90 |
| NHL, last 10 | 90 | 9 | 90 |
| NHL, last 5 | 90 | 6 | 90 |
| NBA, every season | 90 | 25 | 90 |
| NBA, last 10 | 90 | 8 | 90 |
| NBA, last 5 | 90 | 4 | 90 |
| NFL, every season | 90 | 13 | 90 |
| NFL, last 10 | 90 | 9 | 90 |
| NFL, last 5 | 90 | 4 | 90 |

Rare Finds lists are the short ones: each day needs seven different prompts with 6 to 80 certain answers, and a narrow pick has few. Importing a new season (`npm run content:import`, then `content:people`) and publishing a new version with `npm run content:daily` lengthens them. A published version never changes: `content:daily` refuses to overwrite a file with different content, and `tests/content/daily.test.ts` rebuilds two picks and checks the bytes.

## Nothing repeats

Within a pick, every list is played straight through and holds no puzzle twice: no Stat Line player, no Rare Finds prompt and no Nameplate name comes back until the list starts again (see the table above). `tests/content/daily.test.ts` checks every pick's lists against the published files. Big Board deals a fresh board each game from its bank, with no question twice on a board.

## Hosting

The site is published to GitHub Pages by `.github/workflows/deploy.yml`: every push to `main` builds and publishes `dist/`. The site's address is `thedailytally.dev` (`public/CNAME`, and the custom domain in the repository's Pages settings); it is served from the root of that domain, so the link in `404.html` is right as it is. The notes below apply to any other host.

Upload `dist/`. It works at a domain root or in a sub-folder (all paths are relative).

- Let `index.html` and `data/index.json` revalidate (short or no cache). Everything under `assets/`, `data/days/` and `data/extras/` never changes and can be cached for a long time.
- `404.html` is a courtesy for hosts that use one. Its "Go to today's lineup" link points at `/`; change it if the site lives in a sub-folder.
- Sharing uses the native share sheet where there is one and the clipboard otherwise. Both need HTTPS (or localhost). On plain HTTP the result is shown selected, to copy by hand.
- There is no social preview image. Add an absolute `og:image` once the domain is known.

## The pilot

The experiment is whether people come back on their own and bring friends. The site sends nothing anywhere, by design, so measure it by asking: invite about 30 testers and, after a week, ask each one how many different days they played and whether they sent a link to anyone. Their record book shows the streak and the last fourteen days, so they can read the answer off their own phone. Three or more days, or one invite, is the signal. It is a small directional test.

## Tests

- **Unit** (`tests/unit`): UTC dates and rollover, canonical keys, scoring, links, share text and its fallbacks, round state (one answer per question, no skipped reveals), wording, the daily rotation, the three question builders across every fact in the pool, the importers' refusals, and the rules of every game as plain functions: Stat Line clues, guesses and scoring, Rare Finds rarity tiers and its clock (including across a reload), Big Board dealing and awarding, name search, Imposter dealing and vote outcomes, Nameplate marking with repeated letters, Closest Wins (parsing, ties, an exact guess, turn order), picks and their links, and result titles. The store is tested against a stand-in for local storage: one key, first finish only, streaks across gaps and late plays, pruning, erasing, refusal to trust a damaged save, and working from memory when storage is refused.
- **Content** (`tests/content`): every published question against every rule, a validator that is shown to catch each violation, and the generator run in throwaway folders: reproducible bytes, byte-for-byte schedule extension, refusal to overwrite or leave gaps, tamper detection, blocklist, shortage reports that write nothing, and a 60-day run with no repeats. For the arcade and the daily games: every pool question, every mystery clue, every party word and hint, every board, grid, card, target and nameplate against the fact records; a checker shown to catch a changed total, a grid with two solutions, an unreachable target, a repeated spelling and a pool that cannot fill a pack; no game giving the day's rounds away on any published day; every pack filled and every published day's special complete; and the rules for publishing later versions.
- **Browser** (`tests/e2e`): the production build behind a plain static server on a 360×740 phone, a 320×568 phone and a desktop. Stat Line, Rare Finds (its clock across a reload) and Big Board played through, picks (their own puzzles, results, shares and records), retired links, old round links, scoring, repeat taps, carrying on after a reload, color-free feedback, tape accuracy, the reveal's extra line and tags, dated and invalid links, coverage limits, UTC rollover, share and copy fallbacks, keyboard-only play with a visible focus ring, layout, no third-party requests, and the single-file preview copy. Every daily game is played to a result with answers worked out from the published files, then reloaded; the special, a pack set and its replay, a three-round game of Closest Wins, and the record book. Storage: exactly one local storage entry and what is in it, erasing (including what the page held in memory), and play with storage refused. Motion: everything measured after it settles, and a run with reduced motion that checks nothing animates and nothing is missing. All of it again by keyboard, on both phone sizes (including all seven weekday specials), and from the single-file copy.

## Hand-off record

Recorded on 2026-12-03 (UTC), after picks were added, the rounds retired and the game renamed The Daily Tally.

- `npm test`: 351 passed (18 files).
- `npm run test:e2e`: 133 passed.
- `npm run content:validate`: 14 days, 280 questions, arcade and daily-game data v1 with 630 arcade questions, all rules pass. This includes all 90 days of each daily game, every pack, and the special for each published day.
- `npm run content:verify-sources`: all 374 published numbers match the source files downloaded on 2026-12-02 (126 NHL, 125 NBA, 123 NFL).
- Import: 5,320 fact records; 68 independent spot-check totals reproduced exactly.
- One launch-day answer per league was also checked by hand against the cited file with tools separate from this project's code (Python's csv module, awk and grep): Nathan MacKinnon 2025–26, 53 goals in 80 regular-season games (NHL); Donovan Mitchell 2025–26, 1,952 points (NBA); Jared Cook 2019, 9 receiving touchdowns (NFL). The MacKinnon total also matches NHL.com's season recap. This was done before the daily games were added; the questions and their numbers have not changed since.
- The build was also served with `python3 -m http.server` in a sub-folder. All four rounds were completed and every game was opened and played into on a phone-sized viewport (the five daily games, the special, a pack set, both party games, the three arcade modes, the record book), with no failed request and nothing requested outside the folder.
- Screens looked at by eye, in the dark theme on a 390-pixel phone and the light theme on a 320-pixel one: the lineup before and after playing, every daily game in play and at its result, a reveal with its extra line, the special's result, the packs and a pack page, Closest Wins from setup to the final table, and the record book.
- The "starting over" steps above were run in a throwaway copy and rebuilt every published file byte for byte.
- A clean copy (`npm ci`, build, tests) was run from scratch.

Not verified:

- Real phones. Everything was checked in Chromium with phone-sized viewports and touch emulation. Safari on iOS in particular was not run, and neither was a real native share sheet (it was simulated).
- Saving on real devices. Local storage was exercised in Chromium, including a browser that refuses it. Safari's private mode, in-app browsers (a link opened inside a chat app often has its own separate storage, so a streak started there does not follow the player to their main browser) and browsers that clear site data after a week without visits were not.
- Hold-to-look with real fingers. The Imposter card was exercised with an emulated pointer and with the keyboard. How a long press behaves in iOS and Android browsers (callouts, text selection, a second finger on the glass, a notification arriving) was not.
- The phone keyboard in Closest Wins. The number box asks for a numeric keypad; which keypad each phone shows, and whether it covers the "Lock it in" button on a short screen, was not checked on a device.
- Screen readers. Roles, names, focus order and live announcements are in place and tested structurally, but no screen reader was used. The pass-the-phone games are the weakest case: a card or a guess that must stay private at a shared table was not designed around a screen reader and may not be usable with one. Stat Line, Rare Finds and Nameplate announce each result, but have not been listened to; Rare Finds' 25-second clock may be too short with a screen reader.
- Whether the puzzles are fun, and how hard they are. Stat Line players, Rare Finds rarity and Big Board levels all lean on one measure of how well known a player is, worked out from how often and how high he appears in the fact pool. It is a proxy: a star whose best years are just outside the seasons on file (Michael Jordan in 2002–03) counts as obscure, and some level-1 Big Board questions will feel hard. Nobody outside this project has played the new games.
- Every screen in the light theme by eye. The browser tests run in the light theme; the screens reviewed by eye are the ones listed above.
- The licensing questions above.
