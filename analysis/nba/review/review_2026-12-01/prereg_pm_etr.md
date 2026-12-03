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
  nights: median 90% agreement, range 74-99%, median 38 untagged takes; under the amended takes rule below: median 94%,
  range 78-99%, median 22 untagged takes).
- **Tags (rule 5):**
  - **PROVEN:** forward beats PREVIOUS by more than 2 SE and on most forward nights;
  - **DIRECTIONAL:** better on 60%+ of forward nights;
  - **NOISE:** otherwise.
  - The tagged-read takes are graded on their own. If they win, keep them; if they lose, the next review proposes
    dropping them too.

## Amendment (2026-12-01, before the first forward night counts; made after seeing (e)'s backtest)

**Why:** the operator's actual reading habit. He reads ETR's projections rounded to whole points and orders by ADP inside
the same whole number. He doesn't want micro moves (reordering inside one rounded projection) to count as off-rule takes.

**Backtest of the rounded order:** (r) ETR rounded to whole points, ADP within ties. It's called (r) because the pod
replay's (g) was already taken. Pod replay, PM, the same 35 nights, pods and seats, 80% ranges; output in
pm_etr_rounded_output.txt.

| List | Top 10% | Top 1% |
|---|---|---|
| (a) his list | 11.77% | 1.28% |
| (e) ETR straight | 16.85% | 2.20% |
| (r) ETR rounded | 16.06% | 2.15% |
| (f) ETR in ADP tiers | 16.99% | 2.96% |

- (r) − (e): −0.79 (−1.80 to +0.21) top-10% points, −0.06 (−0.24 to +0.12) top-1%. Both ranges span 0, so (r) is not
  worse than (e) beyond noise.
- PM decision pairs where (r) and (e) differ (inside one whole number), on actual: rounded right 47% ± 3% (13 of 34
  slates), NOISE (pooled 50% of 518).
- Against his PM board, rounded is right 55% ± 2% (23 of 35), the same as straight's 55%.

**So, from 2026-12-01:**

1. The button's default is ETR rounded to whole points with ADP inside a whole number. Straight decimals stay as an
   option (More, "ETR straight"). The build records which ran (`pm-etr-round` / `pm-etr-straight`).
2. **Takes:** a move counts as a take only if it changes the order across different rounded-ETR values, or reorders two
   equal-valued players across a tier line at the lock. Reordering inside one whole number in one tier is never a take.
   The ETR used is ETR at the PM lock (`etr_pm`, else its last upload).
3. **The primary grade becomes (a) − (r).** (a) − (e) and (a) − (f) are reported beside it. The PREVIOUS numbers in
   (a) − (r) terms: −4.29 (−6.50 to −1.98) top-10% points, −0.87 (−1.42 to −0.31) top-1%.

**Noted, not acted on:** (f), ETR inside the button's ADP tiers, beat ETR straight on top 1% over these 35 nights (+0.75,
+0.20 to +1.36; level on top 10%: +0.14, −1.69 to +2.06). It beat (r) on top 1% too (+0.81, +0.27 to +1.42). The forward
test still runs (r), as approved. (f) is graded beside it every night in the pod replay.

## Status note (2026-12-02)

- **The 2026-12-01 slate** was locked under (r), ETR rounded, the default at the time. It counts under that default.
- **The operator asked to adopt (f)** as the PM default, described as "ETR inside the button's ADP tiers".
- **That description was mine, and it was wrong.**
  - (f) as built: tiers start from ETR's ladder and move one tier toward ADP's at 2+ apart, with the 11-13 order rules
    inside.
  - **The method in his words** (the 11-18 ADP-floor tiers with ETR rounded inside all five, here (v)) was backtested
    on 2026-12-02 over the same 35 PM nights, in pm_etr_variants_output.txt. Top 1% / top 10%:

    | List | Top 1% | Top 10% |
    |---|---|---|
    | (v) | 1.86% | 14.92% |
    | (r) | 2.15% | 16.06% |
    | (e) | 2.20% | 16.85% |
    | (f) | 2.96% | 16.99% |

  - (v) − (f): −1.10 top-1% points (−2.00 to −0.27).
- **The board stays on (r) until he chooses with the correct labels:** (f) as built, (v), or (r). The adoption
  amendment is held until then.

## Operator adoption of (f) (2026-12-02; the forward test becomes monitoring)

**Decision:** relayed in his words, "Sounds great. Let's proceed with F, and we'll make that the default button starting
tomorrow". He wrote "dot", which the coordinator read as "that".

- **(f) exactly as built** in the pod replay is the PM default from the 2026-12-02 slate.
  - It's `scripts/nba_tier_history.build`, base "etr", under the 11-13 ruleset: ETR's ladder tiers moved one tier toward
    ADP's at 2+ apart; VALUE / rest / PRICEY; the 11-13 PM order rules inside; the T4 PRICEY drop; the Q rules; T5's
    drafted% line and 20-minute floor.
  - **On the board:** PM = ETR builds it with the board's own 11-13 code (`nbaBuildLaddersNew`, `NBA_PM_BASE` "etr"), via
    `nbaBuildPmF`. It reproduced the Python build's order and cut exactly on 6 past slates (11-05, 11-09, 11-13, 11-18,
    11-24, 11-30; two of them 4-drafter). brrSelfTest checks 11-30 on every run.
  - ETR rounded and ETR straight stay under More.
- **Reason:** it was chosen after comparing the variants on 35 PM nights. (f) beat ETR straight on top 1% by +0.75
  points (+0.20 to +1.36), and beat ETR rounded by +0.81 (+0.27 to +1.42).
  - (v), the "ADP tiers with rounded ETR inside" reading, came out 1.10 below (f) (−2.00 to −0.27).
  - Full table: pm_etr_variants_output.txt.
- **The 2026-12-01 slate** ran under (r) and counts as (r).
- **Monitoring, not a test:** 14 PM nights from 2026-12-02, in the pod replay.
  - (f) against (r), (e) and his old list (a), in top-1% and top-10% points with 80% ranges, by band.
  - **Stop-check:** if (f) − (r) on top 1% over those nights has its 80% range wholly below 0, the review flags it and
    puts the switch back to the operator.
- **Takes (from 2026-12-02):**
  - moves off (f)'s built order (`pm_built`, the build the button saves), across different rounded-ETR values or across
    a tier line;
  - reordering inside one whole number in one tier is never a take;
  - takes involving a player tagged at lock count as tagged reads, as before.
  - Tracked nightly in analysis/nba/report/draft_windows.md.

## Amendment 2026-12-03: the PM default goes to (r), (f) to PREVIOUS

- **Decision (operator, 2026-12-03):** the PM default is M1 = (r), ETR's latest file rounded to whole points, highest
  first, ADP inside a whole number, tier lines on ETR's rank ladder. Effective the 2026-12-03 slate. (f) stays under
  More as PREVIOUS; ETR straight stays under More.
- **Reason:** 2026-12-02 showed the PRICEY / drafted% and VALUE-first layers producing rankings the operator won't draft
  from, and the board's build of (f) drifted from the replay's on 12-02 (T2 order, T5 tail). The drift is being chased
  separately; (f)'s code does not change until its cause is reported.
- **Cost, recorded before any forward night:** on the 35-night backtest (r) − (f) was −0.81 top-1% (−1.42 to −0.27),
  level on top 10%. That backtest flatters (f): (f) was selected on those same nights.
- **Unchanged:** the morning board and the AM button.
- **Monitoring:** (f), (r), (e), M2 and ADP graded nightly in the pod replay from 2026-12-03 (`pm-etr-round` in
  rule_dates.json); review 2026-12-16 at 14 PM nights with rule-5 tags (PROVEN / DIRECTIONAL / NOISE). No pass bar
  changes after results are in.
- **Takes:** from 2026-12-03 they are moves off the built PM order the button saves, which is now (r); the rest of the
  takes rule stands.
