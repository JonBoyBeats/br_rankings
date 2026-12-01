# Pre-registration: review section 9, lineup building (2026-12-01, before any result)

Coordinator's request, approved by the operator. Analysis only; tags per process.md rule 5. Code:
`scripts/nba_review_s9.py`.

## Method: section 13's, unchanged

- **Teams:** contests with 900+ entries.
- **Cohorts by finish within the contest:** Top 10 (colour only), Top 1%, 2%, 5%, 10%. The full field is the
  denominator.
- **Leverage** = cohort rate / field rate − 1, with the whole gradient and its n.
- **The cluster** is the per-slate Top-1% leverage: mean ± SE over slates, and slates with positive leverage.
- **Ours** is our share of teams with the flag.
- **Kinds:** STRUCTURAL (known at the draft) or OUTCOME (who smashed).
- **The report** is `nba_review_s13.report`, run on the flags below.
- **Tags:**
  - **PROVEN:** per-slate mean beyond 2 SE, positive (or negative) on most slates, and the gradient holding from Top 10%
    to Top 1%;
  - **DIRECTIONAL:** the same sign on 60%+ of slates;
  - **NOISE:** otherwise.
- **Round** is a pick's place in his team's six by at-pick ADP (1 = earliest). Pick order isn't public.

## Flags (all STRUCTURAL unless marked)

**Position mix** (PG/SG = guard, SF/PF = forward, C = center, from the daily record):

- 3+ guards;
- 1 or fewer guards;
- 3+ forwards;
- 2+ centers;
- no center.

**Team and game stacks:**

- team stack 2+;
- team stack 3+ (section 13's);
- game stack 3+ (section 13's);
- a 2-man team stack with no opponent from that game;
- a 2+ team stack with a bring-back (an opponent from the same game);
- 1+ pair of opposing players from one game;
- 2+ such pairs.

**High-ADP picks paired with late ones:**

- the round-1 pick with a teammate in rounds 5-6;
- the round-1 pick with an opponent in rounds 5-6.

**Chalk count by round** (chalk = drafted in half the pods or more, the contest's drafted share):

- 5+ of 6 chalk;
- 2 or fewer chalk;
- rounds 1-3 all chalk and rounds 4-6 at most 1 chalk ("chalk early, contrarian late");
- rounds 1-3 at most 1 chalk and rounds 4-6 all chalk ("contrarian early, chalk late");
- rounds 5-6 both under 25% drafted.

**Ceiling / median mix (ETR):**

- Ceiling tilt = Σ ETR's board number (median nudged to ceiling) / Σ ETR's own median over the six picks.
- Q4 (ceiling-heavy) and Q1 (median-heavy) within the contest.
- Only teams with ETR on all six picks.

**Reaches and values by where in the draft:**

- A pick's estimated overall pick is its rank among its pod's picks by at-pick ADP.
- **Reach:** his at-pick ADP is 6+ later than that estimate. **Value:** 6+ earlier.
- Flags:
  - a reach in rounds 1-2, 3-4 and 5-6;
  - a value in rounds 1-2, 3-4 and 5-6;
  - 2+ reaches;
  - 2+ values.
- The estimate is structural, but it reads the pod's whole draft, so it's labelled "estimated".

**OUTCOME, for context:**

- a stack's team (2+) had the night's top team total among drafted teams;
- a game stack (3+) came from the night's highest-scoring game.

## Ours

Our share on every flag, beside the field's and the Top 1%'s, per the report's "ours" column.

Nothing above changes after the results; any other cut is labelled post-hoc.
