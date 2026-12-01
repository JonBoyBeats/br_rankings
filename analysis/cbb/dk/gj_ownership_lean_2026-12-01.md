# Gajewski full lean vs blend as the field's value input (pre-registered 2026-12-01)

Operator question: as a proxy for the field's ownership, does leaning FULLY on Gajewski's value beat blending it with
ours? Analysis only. Written and committed before anything below is run. Per-player source values stay in the private
research repo; this file and the scorecard carry aggregates only.

## Data

- Slates with a banked Gajewski file AND graded real ownership: 157547 (11-27 main), 157555 (11-28), 157384 (11-29),
  157386 (11-30), so **4 slates**. 157545 (11-27 early) is a source night for value_own but has no Gajewski file, so it
  can't enter a Gajewski comparison; it's reported only for V0.
- Rows: `dk_eval.own_grade_rows()` player-contests (real ownership a, entries n), as value_own uses. Grading on the
  same rows for every variant.

## Variants (leave one slate out; fitted on the other slates, graded on the held-out one)

- **V0, current:** the logged raw ownership (`own_raw`, from our projection) + the live correction's terms
  (`dk_source._own_fix_terms()`: chalk_team, big; q if live), refit by OLS on the other slates, applied to players
  at raw ≥ DEPLOY_OWN, exactly as value_own Test 2's PREVIOUS.
- **VA, blend:** V0 + Gajewski's value (pts/$1k) as one extra term (value_own's `val_gj` variant).
- **VB, full lean:** the field model re-run with Gajewski's projection as the VALUE INPUT. BRR
  `dk_cbb_field.field()` is called on the slate's lock-time player file (the `_proj.json` as committed before the
  first tip) with `fp_dk` replaced by Gajewski's FPTs where he has the player, ours where he doesn't (fallback count
  reported). Same styles, seed 7, n = FIELD_N × RAKE_POOL, q = 1 (no gate). Its raw ownership replaces `own_raw`;
  the correction terms (chalk_team computed from that raw) refit on top, as V0.
- **V0r, reproduction:** the same re-run with OUR `fp_dk` (same seed, n, q). The fair comparator for VB (same
  machinery); its gap to logged V0 is reported as a reproduction check.
- **VC, optional:** VB + our value (pts/$1k) as an extra term.

## Grading (S3, as value_own)

Per held-out slate: chalk MAE and off-by-10+ rate (`dk_chalk_miss.grade`), Spearman of the prediction with real
ownership (per contest, averaged), and the concentration miss (real top-8 owned total minus predicted top-8 total, per
contest, averaged). Reported: mean ± SE over slates; k of 4 slates better than V0 (and VB vs V0r); VB vs VA head to
head; by contest type where a type has 3+ slates.

## Pass bar and n

With 4 slates nothing is decided: every result is **DIRECTIONAL** at best. Rule 5 on chalk MAE: PROVEN needs gain >
2×SE, better on most slates and off-10+ not worse beyond noise, at **10+ Gajewski slates** (the value_own decision
point). The comparison re-runs nightly into source_grades.json (`gj_lean`) and shows on the scorecard with its count.

## Results (2026-12-01, run after the pre-registration above)

4 Gajewski slates (157547, 157555, 157384, 157386), 17 contests, 1,794 player-contests; correction terms chalk_team +
big. **Fallback to ours: 0 players** on every slate (Gajewski had every live lock player). **Reproduction:** the re-run
with our projection (V0r) matches the logged own_raw exactly on all 4 slates (Spearman 1.000; identical grades), so
VB differs from V0 only by the value input.

Held out, mean ± SE over 4 slates:

| Variant | Chalk MAE | Off 10+ | Spearman | Top-8 miss (real − pred) |
|---|---|---|---|---|
| V0 current | 13.69 ± 1.61 | 54.0% | 0.819 | +59.9 ± 14.5 |
| VA blend (+ GJ value term) | 12.02 ± 1.27 | 49.2% | 0.823 | +36.2 ± 7.6 |
| VB full lean (field re-run on GJ's projection) | 11.62 ± 1.41 | 46.5% | 0.845 | +56.4 ± 25.3 |
| VC VB + our value term | 11.21 ± 1.11 | 44.6% | 0.843 | +47.8 ± 22.0 |

Chalk MAE gain vs V0: VA +1.67 ± 0.57 (better on 4 of 4); VB +2.07 ± 1.12 (3 of 4); VC +2.47 ± 0.97 (3 of 4).
**VB vs VA: +0.40 ± 1.33, VB better on 2 of 4.** Per slate, VB beat VA clearly on 157384 and 157386 and lost on 157547
and 157555.

By contest type: main (3 slates) V0 10.42 → VA 9.28 → VB 7.78 (VA +1.14 ± 0.10, 3 of 3; VB +2.64 ± 1.78, 2 of 3; VB vs
VA +1.51 ± 1.86, 2 of 3). Qualifier (4 slates; paused type, context) V0 19.36 → VA 17.50 → VB 17.23.

**Read (DIRECTIONAL, 4 slates):** both ways of using Gajewski beat today's ownership on chalk MAE and off-10+. The full
lean (VB) is ahead on average and ranks players better (Spearman 0.845 vs 0.823), but it's no more consistent than the
blend (2 of 4 head to head, SE three times the gain), and the blend fixes the top-chalk concentration miss far better
(+36 vs +56). Not decided: re-runs nightly (source_grades.json `gj_lean`, the scorecard's sources section); a decision
at 10 Gajewski slates under rule 5.
