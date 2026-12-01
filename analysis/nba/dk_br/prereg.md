# DK Battle Royale board: pre-registration (2026-11-30)

Set before any DK Battle Royale results existed. The board is `nba_dk.html`; its logic is `dkbr.js`.
DK Battle Royale data is its own platform and is never pooled with Underdog.

## The ranking rule (starting rule)

- **Value** = 0.75 x projection + 0.25 x ceiling (the owner's 75/25). The weight is a page setting.
- **Source**: ETR's full-day DK Proj and DK Ceiling, joined on DK ID. For a team ETR's file doesn't cover, our model
  rescored to DK scoring (points + 1.25 reb + 1.5 ast + 2 per stock - 0.5 per turnover, from the mirror's per-minute
  rates; no threes or double-double bonus, so approximate), with the slate's median ETR ceiling/projection ratio as
  its ceiling. Flagged "ours" on the board.
- **VORP** = value - replacement level at the player's DK position (G or F/C). The replacement level is the value of the
  best player at that position left undrafted after a pod of 6 snake-drafts 7 rounds, averaged over 400 simulated pods
  (seed 20261130). Each simulated drafter is a DK-default drafter (DK's pre-draft order) or a value drafter (the
  board's value order) with equal chance, with N(0, 2.5) rank noise, and every team ends with at least 2 G and 2 F/C.
- **Order** = VORP, then value, then DK's order. Out players (ETR 0, missing from ETR's file for a covered team, or
  tagged O) go last in DK's order; those DK ranks in its top 60 are flagged.
- **Tiers** break at a drop of 2.0+ VORP or after 8 players. A cap split is labelled as such. Tiers are the structure of the copied list
  (headers with the drop between tiers); the owner orders players by hand inside a tier.
- **Q / Doubtful** (added 2026-11-30, display only, not used to order): chance to sit from our sit model, else a measured
  default (morning Questionable tag: sat 69 of 152, 45%; Doubtful 9 of 10; 39 main slates of analysis/nba/daily).
  Risk-adjusted value = value - P(sit) x E[max(0, projection - bench)], where bench is the lowest of six scores on a
  simulated pod roster with no out player (scores normal, sd = max(3, ceiling - projection)).
- **Bench rule on the page**: DK benches the lowest scorer only if 2 G + 2 F/C remain, so 4-3 / 3-4 is the shape where
  the bench covers everyone.

## What gets graded after each slate

On the exported standings (with lineups), per slate, never pooled across platforms:

1. Rank correlation with actual DK fantasy points: the board's order vs DK ADP/default order vs plain projection order.
2. VORP order vs plain value order: which put more of the top-scoring players higher (paired pairs where they disagree).
3. The ceiling weight: 75/25 against projection only (0/100) and 50/50, scored the same way. The weight changes only on a
   settled result over enough slates, and the bar is set before looking.
4. Pod fill timing (when the export or lobby shows it): did late-filling pods draft differently on late news?

## Rule change, 2026-11-30 evening (owner's decision, after drafting the first slate; before any results were graded)

- **Order by value**, not VORP. VORP stays as a column. A position is flagged thin only when its replacement level is
  **3.0+ points** below the other position's (THIN_POS); on 11-30 the gap was 0.2-0.5.
- **Tiers** break on value: a drop of 2.0+, or after 8 players.
- **Q players on the same scale.** A player's best-ball worth is m(v) = E[max(0, v - bench)], bench = the lowest of six
  one-night scores on a simulated pod roster. A Q player is worth (1 - P(sit)) x m(v); his **Q worth** is the v' with
  m(v') equal to that, and he is ranked at v'. P(sit) as above (sit model, else 45% Q / 90% Doubtful). On 11-30 this
  took Murray (sit 43%) from 37.8 to 30.9, in line with the earlier risk-adjusted 30.6.
- A page toggle swaps in the owner's hand rule: every Q at the end of the tier below his full-value tier.
- The page counts the owner's G/F-C picks per draft toward 4-3 or 3-4 (never 5-2).

## Standings tests (pre-registered 2026-11-30, before the first export)

DK only, never pooled with Underdog. Each test is reported per slate and pooled across slates. Finish = percentile of
total points within the contest (0 = first). The week is not the unit here: the slate is, so a pooled difference counts
only if it has the same sign on most slates.

- **(a) Live players.** Finish by how many of the seven actually played: 7 vs 6 vs 5 or fewer. Hypothesis (owner's):
  7 live finishes better than 6, and 6 better than 5 or fewer.
- **(b) Shape.** Finish by G/F-C split: 4-3 or 3-4 against 5-2 (and 6-1 or worse, reported alone if it appears).
  Hypothesis: 4-3/3-4 finishes better.
- **(c) Q players.** Lineups that drafted a player tagged Q or Doubtful at draft time, split by whether he played:
  finish against lineups with no Q. Hypothesis: a Q who plays is neutral or better; one who sits costs less than a
  dead slot would without the bench.

**Minimum before any conclusion:** at least 8 slates, at least 100 lineups in each group pooled, and the same sign in at
least 6 of the 8 slates (a sign test across slates). Before that, results are logged as directional only. Nothing on
the board changes on these tests until the bar is met, and the bar is not changed after seeing results.

## Correction, 2026-11-30 night: who was out

ETR's zeros are a snapshot from when its file was downloaded (Reaves was ETR 0 on 11-30 and played). From now on:
the board flags OUT (red) only on our injury feed's out tag; an ETR 0 without it is "unconfirmed out" (amber), shown
with the file's download time. Every test decides who played from the actual result (box-score minutes > 0, else DK
points not 0), never from ETR's zeros or pre-game tags. Test (c)'s Q definition (tagged Q/Doubtful in any of the
day's snapshots) is unchanged.

## Known out at lock (added 2026-11-30 night, before any final-score export)

ETR's at-lock full-day file (`<date>_ETR_NBA_Full_Day_Projections_lock.csv`) is the record of who was out at lock
(owner's rule: absent or DK Proj 0 means ruled out, a projection means in). Played is still decided by box-score
minutes. Beside test (a), lineups are split descriptively: all 7 played / dead, every dead player known out at lock /
dead, at least one a surprise (in at lock, did not play). The board treats a loaded `_lock` file's zeros as confirmed.

## Data-source fixes, 2026-12-01 (after slate 1's first run; definitions unchanged)

- **Played**: our daily record covers only Underdog's player pool, so deep DK players fell back to "DK points not 0".
  The tests now read the night's ESPN box scores too (minutes > 0; cached in analysis/nba/dk_br/box/<date>.json).
- **Q at draft time**: the definition ("tagged Q or Doubtful in any of the day's snapshots") now also reads our injury
  feed's snapshots (the mirror's nba_sit.json history) from that morning to the contest's start, beside the daily
  record's Underdog tags. On 11-30 this added DK-only Q players (Duncan Robinson, Keldon Johnson, Huerter, DeRozan...);
  "Q played" stayed tiny (2 lineups) because the heavily drafted Q players (Murray 310, Cade 99, Reed 52 lineups in
  the $50K) all sat. Made after seeing slate 1, so slate 1's (c) row is descriptive either way.
