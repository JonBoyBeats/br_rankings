# Pre-registration: the three follow-ups to sections 13 and 1 (2026-12-01, before any result)

Operator-approved; analysis and backtests only, no live change without his go. Tags per process.md rule 5.

## 1. The rising-player fix

- **Signal (computable in the morning):** a player's last 3 played games average 4+ more minutes than his usual (the
  morning file's `min`, from the mirror's minutes file as of 8:30am PT).
- **Correction:** the board moves box minutes halfway to the last 3 already. The fix moves them the rest of the way
  for a firing player, applied to the recorded morning number as a whole:
  new = ours_am × (1 + 0.5 × (l3 − usual) / usual), capped at +25%. A half-dose variant (a further quarter of the way)
  is reported beside it for the dose, not as a second chance to pass.
- **Grade:** on the recorded morning number (23 slates), MAE and bias vs ETR's final in the top 12 / 36 / 60 by ADP and
  the full field; ± SE over slates; k of n slates better. No parameter is fitted, so every slate is held out.
- **Pass:** top-36 MAE better with gain > 2 × SE over slates and better on most slates (PROVEN); right way on 60%+ of
  slates (DIRECTIONAL). Full-field MAE no worse than +0.05 in either case.
- **CLV link:** among top-60 players, Spearman correlation between the fix's raise and the ADP drift from the morning to
  the close (adp_am − adp_close; positive = moved earlier). And for players we drafted that the fix raises: their rank
  on the fixed morning board against the ADP we took them at, beside the same for the recorded board.

## 2. Nightly tracking of the five traits (backfilled, then nightly)

Per main slate (contests with 900+ entries, section 13's definitions): our share, the field's and the Top 1%'s of
(a) ETR's final top quartile in the pod, (b) CLV top and bottom quartiles, (c) the least-drafted quartile (chalk Q1),
(d) a unique 3-man core, (e) a 3+ team stack. Written to analysis/nba/report/lineup_traits.csv (+ .md), backfilled for
every slate on file and run by the nightly workflow.

## 3. The least-drafted share

- **Leak size:** our lineups in the chalk-Q1 quartile against our other lineups, per slate: mean finish percentile and
  top-1% rate, slate-clustered (mean of per-slate differences ± SE), k of n slates.
- **Counterfactual mix:** per slate, our expected top-1% rate (and dollars per entry) if our chalk-Q1 share had been the
  field's 25% instead of ours, by re-weighting our own lineups across the two groups. It cannot capture: what we'd have
  drafted instead (the replacements are assumed to perform like our other lineups), pod and slot effects, correlation
  across our lineups, or a changed field.
- **Operational proposal:** written after the numbers, with PREVIOUS = today's behaviour logged by item 2.
