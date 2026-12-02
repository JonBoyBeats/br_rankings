# Pre-registration: section 10 addendum, what to do from each slot (2026-12-02, before any result)

**The operator's framing:** slots are random, and he drafts from every one, so the question is what to do from each.
His theory: the strongest teams come from slots 1-2 (some nights 3).

- **H1:** at the early slots' turn, pair the highest-projected players available.
- **H2:** keep Q-tag risk off the early slots.
- **H3:** take swings and Q risk from slots 4-6.

Code: `scripts/nba_review_s10b.py`, built on section 10's seat fit (`nba_review_s10.seats`).

## Shared

- **Data:** 6-drafter contests with 900+ entries.
- **Seats** are estimated as in section 10; the slot groups are early (1-3) and late (4-6).
- **Outcome:** the top-1% rate is primary and the top-10% rate secondary.
- **Comparisons are per slate:** group A's rate minus group B's, from the same contests. Then the mean ± SE over slates,
  and k of n slates (A higher, lower, tied).
- **Tags:**
  - **PROVEN:** beyond 2 SE on the top-1% rate and the same sign on most non-tied slates;
  - **DIRECTIONAL:** the same sign on 60%+ of non-tied slates;
  - **NOISE:** otherwise.
- **Bands:** a band is the closing-ADP rank of the player that defines a flag (top 12 / 36 / 60 / full), where a player
  defines it.

## Tests

1. **By slot (descriptive):** the top-1% and top-10% rate for each slot 1-6, against the field.
   - Split by slate type: **top-heavy** slates are those where ETR's top-2 average minus its 3rd-12th average sits at or
     above the season median; **flat** slates sit below it.
   - Early (1-3) minus late (4-6), per slate, in each type.
2. **H1:** teams in slots 1-3, judged on their two turn picks (rounds 2 and 3).
   - A turn pick is "the highest projected available" when its ETR final, rounded to whole points, equals the highest
     rounded ETR final among players still available in the pod at that pick. Available means not taken by an earlier
     estimated pick, and with an ETR final.
   - Compared: teams with both turn picks highest-projected against teams with neither, in slots 1-3.
   - ETR's final is known at lock, not at the draft. That limit is stated.
3. **H2 / H3, Q exposure by slot:**
   - A team holds Q risk if any pick carried an Underdog Questionable or Doubtful tag that day (the AM tag or the tag at
     lock, from the daily record).
   - In each slot group: Q-holders against no-Q teams, all Q-holders, then split into "every tagged pick played" and
     "a tagged pick sat".
   - **The H2/H3 contrast:** the Q-minus-no-Q gap in late slots minus the same gap in early slots, per slate.
4. **Reach by round and slot:**
   - A reach of 6+ picks in rounds 1-2, 3-4 and 5-6 (section 10's definition), against no such reach.
   - Within each slot group, and the late − early contrast.
5. **The turn:** section 10's back-to-back teammates / same-game flags, split early (slot 1) against late (slot 6), each
   against teams in the same slot without the pair.
6. **Our pick against the board's best available, by slot group and round.** This uses section 10's post-hoc
   played-only definition, pre-registered here for this split. The "(f) order" named in the request isn't on file for
   past nights. The board read is the one we drafted from (the AM or PM lock).
7. **Pick source:** not in the exports (section 10).

## The "rules by slot" proposal

A rule is proposed only for a test that comes out PROVEN or DIRECTIONAL with the predicted sign. Anything else is
reported, not proposed.
