# Pre-registration: the afternoon straight off ETR, forward test (2026-12-01, before any forward result)

**What changed:** the operator's yes, relayed 2026-12-01, after review section 6. It starts with the 2026-12-01 slate.

## The rule

- His PM drafts go straight off ETR's latest file in all five tiers.
- On the board: press **PM = ETR** (beside Tiers) after each ETR upload. Then Lock PM and Export.
  - It orders everyone by ETR's latest file, highest first, ADP on ties; the unprojected follow by ADP.
  - Tier lines sit at an ETR-rank ladder: T1 to its first break, then ranks 15 / 22 / 30 (4-drafter 10 / 15 / 20).
  - The cut stays where it was (default 40).
  - It's saved as the build, so the record's `pm_built` is ETR's order and any hand move after it is a logged take.
- **His own reads stay only for late news and tags ETR's file hasn't caught.** No manual tagging is needed: a take
  involving a player with an injury tag at lock counts as a tagged read, and the rest as off-rule moves.
- **The 9am auto-drafts and the 2:45-3:45pm drafts** both run off ETR-refreshed rankings. That links this to the
  draft-window test (prereg_draft_windows.md); its tracker gains the nightly adherence columns below.

## PREVIOUS

His PM board as it was through 2026-11-30, from section 6:

- against ETR straight on actual, his PM board was right on 45% ± 2 of decision pairs in the top 60 (10 of 35 slates);
- the pod replay had ETR straight +4.88 top-10% points (+1.89 to +7.82) and +0.94 top-1% over his locked list (34
  nights).

## Grading (fixed here)

- **Forward:** 14 nights from 2026-12-01 with a PM lock.
- **Primary:** the pod replay, his locked list (a) against ETR straight (e), PM, over the forward nights. If he follows
  the rule, (e) − (a) should go to about 0, from +4.88.
- **Beside it:**
  - the morning report's PM pairs (your PM ranks against ETR's last, on actual), by band (top 12 / 36 / 60 / full);
  - against PREVIOUS's per-slate rates, two-sample over slates.
- **Takes:** per night, the PM decision pairs where the lock disagrees with ETR's order, split tagged (late news, a read
  on a tag) and untagged (off the rule). Graded on actual, by band.
- **Adherence, nightly** in analysis/nba/report/draft_windows.md: the share of PM decision pairs where the lock agrees
  with ETR, with the take counts. A forward night with more than 5 untagged takes is flagged as off the rule (PREVIOUS, 33
  nights: median 90% agreement, range 74-99%, median 38 untagged takes).
- **Tags (rule 5):**
  - **PROVEN:** forward beats PREVIOUS by more than 2 SE and on most forward nights;
  - **DIRECTIONAL:** better on 60%+ of forward nights;
  - **NOISE:** otherwise.
  - The tagged-read takes are graded on their own. If they win, keep them; if they lose, the next review proposes
    dropping them too.
