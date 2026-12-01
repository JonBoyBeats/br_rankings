# Pre-registration: teammates of a returning player in the morning Proj (2026-12-01)

Written before any result. Owner's observation: players who gained while a star sat stay projected too high once the
star is back (Hawks: Daniels / Alexander-Walker / Okongwu after Jalen Johnson's return; Sixers: Edgecombe with Embiid
and LeBron back; maybe Grizzlies around Ty Jerome). No change goes live until the owner approves.

## What the board does now (index.html, nbaValues before ETR's file)

base = (1 - w) x ETR average + w x box number, w = 3 / (ETR days + 3). The ETR average is his last 10 ETR days, each
with our bump for a missing CORE teammate (morning file's top four by minutes) taken back out (nbaBump: our table,
leaned to his own with/without split). The box number gives back -bump x seen for a core teammate back (seen = share of
his last 10 the teammate missed). The x1.5 "fresh out" factor applies to tonight's outs only, never to the de-bump.

## Data

- Nights: every 2025-26 main slate in analysis/nba/daily with an ETR final on file.
- The morning inputs as they stood that morning: the mirror's nba_morning.json and nba_minutes.json from its git
  history (last commit before 9am PT that day).
- ETR history: each prior main slate's ETR final number (etr_last in the daily record). The board's own store holds
  every upload; this is the one we can rebuild, and it is the closest stand-in.
- Results: actual Underdog points (daily record), ETR's final (etr_last).

## Replica check (before any candidate is graded)

A Python port of the board's morning path must reproduce the recorded Lock AM number (ours_am) within 1.0 point on
80% of player-nights where ours_am exists. If it falls short the study reports the gap and grades candidates against
the replica's own baseline, labelled as such.

## Subsets

- All: every player-night with an ETR final and 12+ usual minutes.
- Returned: a player-night where a teammate played tonight after missing 2+ of his team's previous 4 games, split by
  whether the returnee is core (top four by minutes) or not, and by how many of the player's averaged ETR days had the
  returnee out (0, 1-3, 4+).

## Candidates (parameters fixed here, not tuned)

- (i) Clean days: average only ETR days with no core or high-usage teammate missing, when 3+ such days remain; else
  today's de-bump.
- (ii) Observed shift: de-bump an ETR day by the player's own ETR difference with vs without that teammate (days out
  minus days in), shrunk to the table: weight = h / (h + 3), h = n_out x n_in / (n_out + n_in).
- (iii) Wider core: core = top four by minutes OR top three on the team in usage (upm) OR 24+ minutes over his last 10
  played; both the de-bump and the "back" give-back use it.
- (iv) Stale gap: when his latest ETR day is 4+ days before the slate, the box weight doubles (capped at 1).
- (v) i + iii together; (vi) ii + iii together.

## Grading and decision

- Primary: mean absolute error against ETR's final on the Returned subset (the morning Proj's job is to land on ETR's
  final before the market does). Secondary: MAE and bias against actual points, on Returned and on All.
- A candidate is proposed only if: its Returned MAE vs ETR's final beats the baseline with a night-clustered bootstrap
  90% interval above zero; it is better on 60%+ of nights that have Returned players; and its All MAE vs ETR's final is
  no worse than baseline + 0.05. Among passers, the simplest. Nothing changes on the board without the owner's yes.
- Spot checks in the write-up: Edgecombe, Daniels, Alexander-Walker, Okongwu (and Ty Jerome).

## DK alignment (after the above)

- DK's fallback projection becomes the UD board's projection (with whatever passes) converted per player by his
  season ratio of DK to Underdog points from the box scores (3s and double-doubles included), shrunk to the league
  ratio over his first 10 games, replacing the min x rates approximation.
- One out list everywhere (Underdog's API out tags, our sit feed's O, ETR's at-lock file): not a study item, done now.
