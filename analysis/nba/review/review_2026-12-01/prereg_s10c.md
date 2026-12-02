# Pre-registration: section 10, follow-up 2: the rest of the operator's slot rules (2026-12-02, before any result)

**Already pre-registered and run (prereg_s10b.md 1d9e34d, results 00295f2):**

- H1 on ETR's final;
- H2, Q exposure by slot (played / sat, the late − early contrast);
- reaches of 6+ by round and slot.

**This adds the remaining pieces**, on the same estimated seats. The caveat stands: Underdog publishes no seats, so each
team's seat is the snake slot that best fits its at-pick ADPs (section 10). Code: `scripts/nba_review_s10c.py`, on
`nba_review_s10b`'s rows. The method, outcome and tags are as in prereg_s10b.md: per-slate A − B on top-1% (top-10%
beside it), mean ± SE, k of n slates.

1. **H1 on the board.** As H1, but "highest available" is the top of our PM lock order (`pm_rank`) among players still
   available, on the slates with a PM lock. Slots 1-3: both turn picks top of the board against neither; slots 4-6 for
   contrast.
2. **H3, swings from slots 4-6 against the same from slots 1-3.** Each is against teams in the same slot group without
   the swing, plus the late − early contrast:
   - a late value slide: a value of 6+ in rounds 5-6 (section 10's flag);
   - a lower-drafted pick: one in rounds 4-6 drafted in under 50% of the contest's pods;
   - Q exposure: already run in 10b, and quoted.
3. **What lifts seats 4-6.** Within slots 4-6, each of these against its absence (and the same within slots 1-3, for
   contrast):
   - ETR's final team total in the pod's top quartile (section 13's PROVEN trait);
   - CLV top quartile;
   - no center (section 9's avoid);
   - a 2+ team stack with no bring-back (section 9's avoid);
   - H1 on ETR (from 10b).
   - A trait "lifts seats 4-6" if it's positive there, PROVEN or DIRECTIONAL.

Nothing above changes after the results; any other cut is labelled post-hoc.
