# The Daily Tally

A mobile-first daily sports trivia site, live at **thedailytally.dev**. Every day there is a themed five-question special and five daily puzzles, each with a spoiler-free result to paste into a group chat:

- **Today's games**: the special, and Deep Cuts, Squads, Blind Rank, Bust and Nameplate. Each of the five is played with a **pick**: a league (all three, NHL, NBA or NFL) and a span of seasons (every season on file, the last 10 or the last 5). Everyone who makes the same pick on the same day gets the same puzzle (see [Picks](#picks)).
- **Arcade**: Sudden Death, Blitz, Mystery Player, and seven themed packs of questions.
- **Party**: Imposter and Closest Wins, both played by passing one phone around.

On today's lineup these are three tabs, Daily, Arcade and Party, and the lineup comes back on the tab the last game was opened from. A streak counts the days in a row you finished something, and a record book keeps your results.

The site used to lead with four rounds of five questions (NHL, NBA, NFL, Mixed). Those were retired on 2026-12-03: they are no longer on the lineup and no new ones are published, but links to the days that had them (2026-12-01 to 2026-12-14) still open and play.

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
| `npm run content:daily` | Publish a new version of the daily games' lists, one per game per pick (see [Picks](#picks)). Add `-- --dry-run` to see the list lengths and write nothing, or `-- --id d1` to rebuild a published version and check it is unchanged. |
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

Six cards make up the day. Each is one puzzle a day per pick, dated in its link, saved move by move, and shared without giving anything away. The five daily games' links carry their pick: `/?mode=squads&league=nba&span=10&day=2026-12-03`. A link without one opens the pick last used for that game on the device, or all leagues and every season.

| Game | Link | How it plays |
|---|---|---|
| The special | `/?mode=special` | Five more questions on the weekday's theme, drawn from the arcade pool: Football Sunday (NFL rushing yards and receiving touchdowns), Gunslingers on Monday (passing yards), Dime Time on Tuesday (assists), Snipers on Wednesday (goals and made threes), Throwback on Thursday (seasons from 2013 and earlier), New School on Friday (the newest seasons) and Point Night on Saturday (NHL and NBA points). Played and scored like a round. |
| Deep Cuts | `/?mode=cuts` | Three season leaderboards: one per league, or with one league picked, one per stat. Name anyone in the top ten. The leader is worth 10 points and each place down is worth 10 more, up to 100, so the obvious name is the cheap one. One answer per board, 300 points at most. The whole board is shown after each answer. |
| Squads | `/?mode=squads` | Sixteen players in four hidden groups of four: a shared first name, surnames that are colors, a 750-assist season, the top five in one season. Four mistakes end the grid. A guess that is one away says so, and the same four are never charged twice. |
| Blind Rank | `/?mode=rank` | Five season totals for one stat, dealt one at a time. Each goes into a slot from most to fewest before the next is seen, and stays there. One point per card in the right slot. |
| Bust | `/?mode=bust` | Blackjack with season totals, on a felt table. A target and eight cards, each one player's total in one season. The player and season show, the number stays face down. Hit to add a card to your hand, pass up to three times, stand whenever. Over the target scores nothing. Every target can be hit exactly. |
| Nameplate | `/?mode=nameplate` | Spell a player's surname in six guesses. Each letter is marked right place, wrong place or not in the name, and every miss opens a clue: position, seasons, teams, best season, first name. |

What holds for all of them, each covered by tests:

- **Within a pick, no game gives another away.** Blind Rank, Bust and Squads keep clear of the leaderboards Deep Cuts shows the same day for the same pick, and Nameplate keeps clear of the day's Mystery Player.
- **Every puzzle is machine-checked against the fact records.** A board is used only if it is whole (the tenth total is above the smallest total on file, so nobody level with tenth can be missing). A Squads grid is published only if its sixteen names can be split into the four groups in exactly one way, counting every heading each name could fit. Blind Rank totals are far enough apart to call. A Bust target is the best total a perfect player can reach.
- **Each pick has its own list, up to 90 days long.** The lists are in `public/data/daily/d1/<game>/<league>-<span>.json`, and a date's puzzle is its place in the list counted from the day the version took over. A list starts again when it runs out (see [Picks](#picks) for how long each one is).
- **Squads headings are true for the players the game keeps**, which is the top 20 to 40 per league, season and stat. "Top 5 in points, 2016–17 NBA" and "750+ assists in an NBA season" are exact for that reason: both are far above the cut-off.

### The reveal

After an answer, the reveal says more than right or wrong. Where the question's total was one of the ten best that season, a line says so ("That was the 3rd-most goals in the NHL that season"). The place is stored with each question when it is generated, checked by validation against the fact records, and worded by position for the NFL, where rushing and receiving totals are kept per position ("among running backs"). A result decided by under three percent is tagged a photo finish, an exact closest-guess a bullseye, and two or more right answers in a row are counted.

Motion is decoration on top of words that are already on screen: the verdict lands, totals count up, a finished card gets its corner flag, and the best results get confetti. The page text never changes while a number counts, so nothing shifts, and all of it is off when the device asks for reduced motion.

## The arcade

Three modes and the packs. They use the same fact records and the same scoring function as the daily game.

| Mode | Link | How it plays |
|---|---|---|
| Sudden Death | `/?mode=streak` | Answer until the first miss. The first run of a day is the day's deck, in the same order for everyone; it is saved answer by answer, goes in the record book, and can be shared. Runs after that are reshuffled practice, which can still set a personal best. |
| Blitz | `/?mode=blitz` | 30, 60 or 90 seconds on the clock, two-choice questions only. A right answer moves on after 0.45 seconds. A miss shows the answer for 1.3 seconds, so guessing costs time. Every answered question can be checked afterwards, with its source. |
| Mystery Player | `/?mode=mystery&league=nba` | One player a day in each league. You start with 100 points. Six questions cost 10, 10, 15, 20, 20 and 25 points, a wrong guess costs 10, and the fifth wrong guess ends the game. Guesses are picked from a type-ahead list, so points cannot be spent on a name that is not in the game. |
| Packs | `/?view=packs` | The seven weekday themes as a library: six sets of five questions each, played in any order, any time. A set is the same for everyone (`/?mode=pack&pack=gunslingers&set=2`). The best score per set is kept; packs are not tied to a date and do not count towards the streak. |

## Party games

| Game | Link | How it plays |
|---|---|---|
| Imposter | `/?mode=imposter` | Pass-and-play for 3 to 6 people on one phone. Each player holds their own name to see the secret word, and lets go to hide it; an imposter sees only a hint. Then one-word clues in turn, a vote, and the reveal. Two imposters need at least five players. |
| Closest Wins | `/?mode=closest` | For 2 to 6 people on one phone, over 3, 5 or 7 rounds. Everyone guesses the same number in secret, one player's total in one season, and the phone goes round the table. The closest guess takes a point, equally close guesses each take one, and an exact guess takes two. The first guess moves round the table each round, and no total is asked twice in a sitting. |

Party games keep nothing at all: a table lasts as long as the tab.

Rules that hold across the arcade and the party games, each covered by tests:

- **No overlap with the old rounds.** On the days published with the retired rounds, Sudden Death, Blitz and the special never deal a total from that day's rounds, and the Mystery Player is never someone they ask about.
- **Dated like a round.** The day is in the address from the moment a game opens. A dated link such as `/?mode=streak&day=2026-12-03` opens the same deck or the same player for everyone, and a game that has not opened yet says when it opens.
- **Results do not give answers away.** The share text carries the score and the link, never the questions, the player or the word.
- **A card is only open while its name is held.** In Imposter the word is removed from the page when the name is released, when the hold is interrupted, or when the page goes to the background. The imposter's card has the same colors and shape as everyone else's.

### Arcade and daily-game data

`npm run content:extras` builds eight files from `content/facts/` and publishes them together as a version, currently `public/data/extras/v1/`, which applies from 2026-12-01. A game downloads only its own file.

- `arcade.json`: 630 questions for Sudden Death, Blitz, the specials, the packs and Closest Wins. Per league: 105 who-had-more, 70 higher-or-lower and 35 closest-guess. No meaning repeats inside the pool or matches a published daily question, no total is used twice, and no player appears more than four times. Blitz uses the 525 two-choice questions.
- `cuts.json`: every season leaderboard that is whole (165 of them), the list of names a guess can be picked from, and the 90-day order per league.
- `squads.json`: 90 grids, in turn NHL, NBA, NFL and mixed, each with its four headings as rules a program can check.
- `rank.json` and `bust.json`: 90 puzzles each, cycling through the leagues and stats.
- `nameplate.json`: 90 players whose surname is one word of four to eight letters, with the same clue material as a mystery player. No spelling is used twice.
- `mystery.json`: 90 players per league, one for each day of the cycle, each with the answers to the six questions (position, seasons, league leads, best season, teams, initials), plus the list of names a guess can be picked from. Every answer is derived from the fact records and re-checked against them.
- `party.json`: the Imposter words with the hint an imposter sees: 40 players per league, the 94 current teams, and four groups of twelve sports terms.

The themed packs and the daily specials have no file of their own. A pack is a rule over `arcade.json` (`src/shared/packs.ts`): which questions fit, split into six sets by a seeded shuffle with no player twice in a set. A special is five of the weekday pack's questions, moving on each week. Validation checks that the published pool fills every pack and that every published day gets a full special that shows none of that day's totals. A question can sit in two packs (a recent goals total is both New School and Snipers).

A published version never changes: `content/ledger.json` stores the SHA-256 of each file, and validation fails on any edit. After importing a new season, or before the 90-day lists run out, run the command again. The new version takes over from the next day (or from `--from DAY`), and earlier dates keep the version they had. Pack progress is kept per version, so a new pool starts the packs fresh. `-- --dry-run` prints the full review report (every question with its answer, every player's clues, every word and hint, every puzzle of every daily game, every pack set) and writes nothing. The report for the published version is `content/batches/extras-v1.md`.

Team names in clues and in the word list come from strict tables in `scripts/lib/teams.ts`. A team code the tables do not know stops the import instead of being guessed. NFL teams are the team a player finished each season with, and the clue says so. A "name the team" mode was not built: it would need team-level statistics, which are not imported.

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
- League, team and player names appear only as plain text: to say whose statistics a question is about, in Mystery Player clues, and as words in the party game. No league or team logos are used, and the footer says the game is independent.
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
  views/                lineup, question sheet, result, record book, packs,
                        archive, notices
  screens/              one file per playable screen: daily round, the five daily
                        games, special and pack sets (quiz), Sudden Death, Blitz,
                        Mystery Player, Imposter, Closest Wins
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

- **Links.** `/` is today. `/?day=2026-12-01&round=nba` is one exact round and is what gets shared. `/?day=2026-12-01` is one day, `/?view=archive` lists every open day, `/?view=records` is the record book and `/?view=packs` the packs. `/?mode=` takes `special`, `cuts`, `squads`, `rank`, `bust`, `nameplate`, `streak`, `blitz` and `mystery`, each with `&day=` the same way (and `&league=` for Mystery Player). `imposter`, `closest` and `pack` have no date. Bad links, days outside coverage and days that have not opened yet get a plain message and the archive.
- **Date pinning.** A round's day is in its address from the moment it opens, so midnight UTC cannot change the questions mid-round. The home screen switches to the new day by itself and never starts yesterday's round unannounced.
- **State.** Rounds, daily games, the special, the day's Sudden Death run and Mystery Player are saved move by move (see [What is saved on the device](#what-is-saved-on-the-device)). A Blitz run is only recorded when the clock runs out, a pack set only when it is finished, and party tables live in memory for the tab.
- **Look.** A pixel-art system built on one 4-pixel unit: notched corners, hard shadows, sprites drawn in code, and each league shown as its playing surface. Names, numbers and questions are set in Jersey 10 and running text in Pixelify Sans. Digits inside running text are drawn with Jersey 10's block numerals, through a digits-only font face, because a game about numbers cannot have a 5 that reads as an 8. Right and wrong are always a drawn mark, a word and a border style, never color alone. Motion only ever moves things up and down or in place, so nothing is pushed past the edge of a narrow screen, and it stops when the device asks for reduced motion.
- **Policy.** The built page carries a Content-Security-Policy that allows only its own files, so "no third-party requests" is enforced by the browser.

## Picks

A pick is a league (`all`, `nhl`, `nba`, `nfl`) and a span of seasons (`all`, `10`, `5`, counted back from the latest season on file per league): twelve picks in all. `npm run content:daily` builds each game's list for each pick from only the facts that pick covers (`scripts/lib/daily.ts`), using the same builders as before with the league list narrowed. With one league, Deep Cuts shows that league's three stats (one board each) instead of one board per league, and every Squads grid is that league's. Nameplate clues always describe the whole career on file, even when the player was chosen from the last five seasons.

Results, saved progress and records are kept per pick (`rank@nhl-5`; the default pick keeps the plain name, `rank`), so two picks of one game are two puzzles. A game finished with any pick counts for the day's card and the streak. The record book lists each pick played separately. The share text names the pick on its first line, and its link opens that exact pick.

A narrow pick has fewer puzzles before its list starts again. Days per list in version d1 (Deep Cuts: the shortest of its three boards' runs):

| Pick | Deep Cuts | Squads | Blind Rank | Bust | Nameplate |
|---|---|---|---|---|---|
| all leagues, every season | 45 | 90 | 90 | 90 | 90 |
| all leagues, last 10 | 30 | 84 | 90 | 76 | 90 |
| all leagues, last 5 | 15 | 48 | 90 | 40 | 90 |
| NHL, every season | 15 | 32 | 90 | 90 | 90 |
| NHL, last 10 | 10 | 17 | 90 | 90 | 90 |
| NHL, last 5 | 5 | 11 | 51 | 41 | 90 |
| NBA, every season | 25 | 49 | 90 | 90 | 90 |
| NBA, last 10 | 10 | 25 | 90 | 79 | 90 |
| NBA, last 5 | 5 | 17 | 58 | 36 | 90 |
| NFL, every season | 15 | 48 | 90 | 40 | 90 |
| NFL, last 10 | 10 | 48 | 86 | 28 | 90 |
| NFL, last 5 | 5 | 33 | 32 | 10 | 90 |

The short ones are short because the facts run out, not by choice: five seasons of one league have only fifteen season leaderboards, and Bust needs eight cards a puzzle that no other puzzle in the list has used. Importing a new season (`npm run content:import`) and publishing a new version with `npm run content:daily` lengthens them. A published version never changes: `content:daily` refuses to overwrite one with different content, and `tests/content/daily.test.ts` rebuilds two picks and checks the bytes.

The original lists in `public/data/extras/v1/` (cuts, squads, rank, bust, nameplate) are no longer read by the site; they stay because the extras version they belong to is immutable and validated as a whole.

## Nothing repeats

What a player sees on one date is never what they saw on another, within these limits:

| Game | Different every day for | Why it ends there |
| --- | --- | --- |
| Deep Cuts, Squads, Blind Rank, Bust, Nameplate | the length of the pick's list (see [Picks](#picks)), at most 90 days | Each list is played straight through and holds no puzzle twice; no card appears twice in a pick's Blind Rank or Bust list. |
| Mystery Player | 90 days (one cycle) | One player per day of the cycle. |
| The special | 90 days | Every question belongs to one pack's specials only, and each week takes that pack's next set of five. |

The lists hold no duplicates, and nothing makes a game step aside and show a puzzle out of turn. `tests/content/daily.test.ts` checks every pick's lists against the published files.

After 90 days the lists start again unless a new version is published with `npm run content:extras`. A new version made from the same facts reshuffles the same players and totals; adding a season or a stat (`npm run content:import`) is what brings new material. Sudden Death, Blitz, the packs and Closest Wins are replayable modes that draw at random from the arcade pool, so they can show a question that is also in a special.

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

- **Unit** (`tests/unit`): UTC dates and rollover, canonical keys, scoring, links, share text and its fallbacks, round state (one answer per question, no skipped reveals), wording, the daily rotation, the three question builders across every fact in the pool, the importers' refusals, and the rules of every game as plain functions: seeded decks, Sudden Death and its saved run, Blitz timing, Mystery Player points, name search, the stand-in rule and its saved game, Imposter dealing and vote outcomes, Deep Cuts boards with ties, Squads guesses and the count of ways a grid can be split, Blind Rank, Bust and the best line through a deck, Nameplate marking with repeated letters, packs and specials, Closest Wins (parsing, ties, an exact guess, turn order), and result titles. The store is tested against a stand-in for local storage: one key, first finish only, streaks across gaps and late plays, pruning, erasing, refusal to trust a damaged save, and working from memory when storage is refused.
- **Content** (`tests/content`): every published question against every rule, a validator that is shown to catch each violation, and the generator run in throwaway folders: reproducible bytes, byte-for-byte schedule extension, refusal to overwrite or leave gaps, tamper detection, blocklist, shortage reports that write nothing, and a 60-day run with no repeats. For the arcade and the daily games: every pool question, every mystery clue, every party word and hint, every board, grid, card, target and nameplate against the fact records; a checker shown to catch a changed total, a grid with two solutions, an unreachable target, a repeated spelling and a pool that cannot fill a pack; no game giving the day's rounds away on any published day; every pack filled and every published day's special complete; and the rules for publishing later versions.
- **Browser** (`tests/e2e`): the production build behind a plain static server on a 360×740 phone, a 320×568 phone and a desktop. Picks (a league and seasons per game, their own puzzles, results, shares and records), old round links, scoring, repeat taps, carrying on after a reload, color-free feedback, tape accuracy, the reveal's extra line and tags, dated and invalid links, coverage limits, UTC rollover, share and copy fallbacks, keyboard-only play with a visible focus ring, layout, no third-party requests, and the single-file preview copy. Every daily game is played to a result with answers worked out from the published files, then reloaded; the special, a pack set and its replay, a three-round game of Closest Wins, and the record book. Storage: exactly one local storage entry and what is in it, erasing (including what the page held in memory), and play with storage refused. Motion: everything measured after it settles, and a run with reduced motion that checks nothing animates and nothing is missing. All of it again by keyboard, on both phone sizes (including all seven weekday specials), and from the single-file copy.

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
- Screen readers. Roles, names, focus order and live announcements are in place and tested structurally, but no screen reader was used. The pass-the-phone games are the weakest case: a card or a guess that must stay private at a shared table was not designed around a screen reader and may not be usable with one. Squads and Nameplate announce each result, but have not been listened to.
- Whether the puzzles are fun. Every Squads grid has exactly one solution and every Bust target is reachable, by machine check, and the first two weeks of each list are printed in `content/batches/extras-v1.md`. Nobody outside this project has played them, so difficulty is untested: some Squads headings may be too obscure and some Deep Cuts boards too easy.
- Every screen in the light theme by eye. The browser tests run in the light theme; the screens reviewed by eye are the ones listed above.
- The licensing questions above.
