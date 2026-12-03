# Pre-registration: two "merge" PM orders against (f) (2026-12-03, before any result is read)

**Why:** the operator, after the 2026-12-02 PM board under (f), wants something simpler: "merge ADP and ETR, sort ETR
ties by ADP, call it a day". Requested by the coordinator 2026-12-03.

## The lists (PM, every player not tagged Out at the PM lock; anyone unranked by a list follows in ADP order)

- **M1:** ETR at the PM lock rounded to the whole number (half up), highest first; ties by ADP. **This is the same rule
  as the replay's existing (r)**, so M1 is reported as (r); no new list is built for it.
- **M2:** the average of a player's ETR rank and his ADP rank, lowest first; ties by ADP.
  - ETR rank: 1 = highest ETR at the PM lock (`etr_pm`), among players with an ETR number; equal ETR broken by ADP, so
    ranks run 1..n with no gaps.
  - ADP rank: 1 = lowest ADP at the PM lock (`adp_pm`, else closing ADP), over the same players.
  - Players with no ETR number aren't in M2's head; they follow in ADP order (as every list here).
- Beside them: **(f)** the PM default since 2026-12-02, **(e)** ETR straight, **(d)** ADP, **(a)** his old locked list.

## Nights and method (fixed here)

- The same 35 PM nights the (f) adoption was decided on: 2026-10-21 to 2026-11-30, `scripts/nba_pod_replay.py`, every
  real pod with its estimated seats, the same pods and seats for every list.
- **Measures:** top-1% and top-10% rate of the replayed lineups; **paired** differences, pooled over the nights both
  lists ran; **80% ranges** from resampling nights (1,000); nights ahead / behind.
- **Comparisons reported:** M2 − (f), M2 − (r), M2 − (e), M2 − (d), M2 − (a), (r) − (f), (f) − (e), (f) − (d),
  (r) − (d); every list's pooled rates.

## Reading (rule 5)

- A difference is **PROVEN** when its 80% range is clear of 0 and the list is ahead on most nights; **DIRECTIONAL** when
  ahead on 60%+ of nights with the range spanning 0; **NOISE** otherwise.
- Top 1% is the headline (the contest pays there), top 10% beside it.
- This is a backtest on the nights (f) was chosen on, so (f) has a selection edge here: noted, not adjusted.
- No result changes the board. The operator picks.
