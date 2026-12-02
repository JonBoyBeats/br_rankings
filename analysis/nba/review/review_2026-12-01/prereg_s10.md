# Pre-registration: review section 10, the draft room (2026-12-02, before any result)

Coordinator's request, approved by the operator. Analysis only; tags per process.md rule 5. Code:
`scripts/nba_review_s10.py`.

## What the data can and can't show

- **Not in Underdog's exports:**
  - pick order;
  - draft slot;
  - pick source (user / autopick / queue).
- **Autopick and queue behaviour can't be tested.** This is stated, not estimated.
- **Seats are estimated, the pod replay's way** (`nba_pod_replay.pod_plan`):
  - each team's picks in round order by at-pick ADP;
  - each team given the snake seat that minimises the pod's total |at-pick ADP − snake pick number|.
- **That fit pulls picks toward ADP, so reaches are understated.** A pick's reach or value is at-pick ADP − its
  estimated pick number (+ = taken before his ADP).
- **Teams:** contests with 900+ entries.
- **Seats:** analysed on 6-drafter contests only. The 4-drafter slates (pod 4) are reported apart if they hold 5+ slates.

## Shared

- **Cohorts and leverage:** section 13's (Top 10 colour only; Top 1% / 2% / 5% / 10%; the cluster is per-slate Top-1%
  leverage, mean ± SE, slates with positive leverage). Run through `nba_review_s13.report`.
- **Tags:**
  - **PROVEN:** per-slate mean beyond 2 SE, the same sign on most slates, and the gradient holding from Top 10% to Top
    1%;
  - **DIRECTIONAL:** the same sign on 60%+ of slates;
  - **NOISE:** otherwise.

## Tests

1. **Draft slot:**
   - flags seat 1, 2, 3, 4, 5, 6;
   - "a turn seat" (1 or 6: back-to-back picks at the turns) against the middle (2-5).
   - Ours: our seat mix, and our top-1% rate by seat.
   - Bands by the round-1 pick's ADP band don't apply: the seat sets it.
2. **Reach and value by round:**
   - mean (at-pick ADP − estimated pick number) per round (1-6): field, Top 1%, ours (per-slate means ± SE);
   - flags: a reach of 6+ picks in rounds 1-2, 3-4 and 5-6; a value of 6+ in rounds 1-2, 3-4 and 5-6.
   - **"Does reaching pay"** is read from each round band's reach flag.
3. **Our pick against the board's best available** (our teams only):
   - At each of our picks in estimated order, the players still available in the pod are those not taken by an earlier
     estimated pick.
   - The board's best available is the highest still available on the board the team drafted from: the AM lock order
     (`am_rank`) for teams drafted 3h+ before lock (section 5's inferred time), the PM lock order (`pm_rank`) after.
   - **Measures:**
     - the share of our picks that were the board's best available;
     - when not, the "value left": the board's best minus our pick, in actual points and in ETR's final, by round;
     - per-slate means ± SE, k of n slates where the value left is positive.
   - **Tag:** "our deviations from the board cost" when the value left is positive.
   - This reads the board we had. From 2026-12-01 the PM board changes (the PM ETR default), so this is PREVIOUS for it.
4. **The turn:** test 1's turn-seat flag. Plus, for teams at a turn seat, whether their back-to-back pair is two
   teammates or two from one game against the rest (a flag each).

Nothing above changes after the results. Any other cut is labelled post-hoc.
