# Source triangulation (shadow), pre-registration, 2026-11-28

Asked for by the operator on 2026-11-28. Ours, Gajewski and RotoWire are read side by side, and each player is put in a
group by whether the sources agree on **minutes** and on **points per minute** (ppm). A combo projection uses the
sources where they agree and ours where we are thought strongest. It is a **shadow**: nothing feeds the live
projection, fill or exposures. Written and committed before the builder or any grade was run.

Per-player source numbers and the combo projection are paid-source derived and live only in the private research repo
(`data/dk/cbb/sources/triangulation_<date>_<dg>.csv`). This public repo carries only the definitions, the per-player
group and outlier labels (`analysis/cbb/dk/triangulation_labels.csv`, no numbers) and aggregates on the scorecard.

## Definitions (fixed)

- **Players:** every player on the slate who is not Out at lock and whom at least one source projects at 10+ minutes.
- **Sources:** US = our lock-time `fp_dk` and `min`; GJ = Gajewski (`FPTs`, `TTL Min`); RW = RotoWire (DK points
  computed from its category lines with our DK scoring, no double-double bonus, as `dk_source.py` does; `MIN`).
  A source "has" a player only if its file lists him. ppm = DK points / minutes.
- **In/out split (G5):** some listing source has him under 8 minutes (or 0) while another has him at 10+.
- Otherwise, over the sources at 8+ minutes (at least 2 needed, else **ungrouped**):
  - **minutes agree** when (max − min) / mean ≤ 15%;
  - **ppm agree** when (max − min) / mean ≤ 10%.
- **Groups:** G1 = minutes agree + ppm agree; G2 = minutes split + ppm agree; G3 = minutes agree + ppm split;
  G4 = both split; G5 = in/out split. Players with only US are ungrouped.
- **Outlier source** on a split dimension: the source farthest from the mean of the others (minutes or ppm).
- **COMBO projection** (the operator's rule):
  - G1: ours.
  - G2: mean of the *other* sources' minutes × our ppm.
  - G3: mean of *all* sources' minutes × our ppm.
  - G4: ours, flagged toss-up.
  - G5: ours (news decides).
  - Ungrouped: ours.

## Grading (nightly, once box scores are final)

Per group, on players graded (did-not-play = 0 minutes / 0 points):

- MAE of DK points and of minutes for US / GJ / RW / mean of the available sources / COMBO (each source graded only
  where it lists the player);
- |actual − our projection| by group, to check whether the consensus groups really miss less;
- in each split, which source was closest to actual, by which source was the outlier;
- COMBO − US (points MAE gain), per slate, with SE over slates and k of n slates ahead.

## Decision rule (process.md rule 5)

COMBO becomes a projection candidate (arm projection, PREVIOUS = `fp_dk`) only at **10+ graded source slates**, and
only if its points-MAE gain over ours clears the bar: PROVEN = gain > 2×SE and ahead on most slates; DIRECTIONAL =
ahead on clearly more slates than not (about 60–65%+) with a sensible mechanism. Before 10 slates every number is
context. Exposure ideas for G4 come later and are not part of this test.

The 15% / 10% / 8 / 10 minute thresholds are fixed here and are not tuned on results.

## Amendment 2026-11-28, before any grading (the coordinator, consistent with the operator's direction)

Committed before the builder was run or any slate graded. Still logging only.

1. **Projection recipes per group.** Minutes and ppm are graded separately (minutes MAE; ppm MAE on players with 10+
   actual minutes), then their product (points MAE), for: US, GJ, RW; MEAN of the available sources (US included);
   MEDIAN of the available sources (with 2 sources, the mean); the operator's COMBO; and BEST-BY-COMPONENT: per group,
   the source whose minutes and the source whose ppm had the lowest MAE in that group on **prior** graded slates only
   (walk-forward, never the same slate; US until a group has a prior slate), its projection = that minutes × that ppm.
   **Selection rule:** at 10 graded source slates, the live candidate per group is the recipe with the lowest
   held-out points MAE in that group (mean over slates ± SE, k of n), and it must clear rule 5 against US (as above).
2. **Noise per group:** each night logs the realised |actual − proj| / proj by group (players with proj ≥ 10), beside
   the bank's per-tier σ (`bank_noise.json`, miss / mean by salary tier), for a later per-group σ bank candidate.
3. **G5 as play probability:** for every G5 player, each source's in/out call (in = 10+ minutes, out = under 8 or 0)
   and whether he played (any actual minutes) are logged, so a P(plays) × full projection treatment can be fitted
   later.
4. **Cutoffs:** 15% / 10% stay frozen for the count. Each player's raw minutes spread and ppm spread ((max − min) / mean)
   are logged privately so other cutoffs can be checked at 10 slates without recomputing.

Per-player numbers stay in the private repo; aggregates and labels here.

## Amendment 2026-11-30, before grading the rescaled variants: team minutes rescaling

Approved by the operator (via the coordinator, 2026-11-30): built and graded, NOT live.

- For every minutes-based recipe that mixes minutes across sources (MEAN, MEDIAN, COMBO, BEST), a rescaled variant
  (MEAN_R, MEDIAN_R, COMBO_R, BEST_R): per team on the slate, the recipe's projected minutes of every player projected to
  play (not Out; players outside the triangulation rows count at our minutes) are scaled to sum to 200 plus the team's
  expected overtime minutes. No OT rate exists in our data, so the target is a flat 200.
- If the team's top five by projected minutes already sum to within 5% of 200 (190–210), only the rest are scaled
  (proportionally) to fill 200 − the top five's sum (floored at 0); otherwise every player is scaled proportionally.
- Each player is capped at 40 (+ OT minutes, 0 here); the excess is redistributed proportionally to the uncapped
  players, repeated until none exceeds the cap.
- Points = rescaled minutes × the recipe's own ppm (unchanged).
- Graded beside the unrescaled recipes in every group (points, minutes, ppm MAE), so the 7- and 10-slate reviews compare
  rescaled vs unrescaled; the selection rule is unchanged (the per-group winner must clear rule 5 against US), with the
  rescaled variants added to the candidates.

## Amendment 2026-12-01, before any grading of these recipes: the strengths recipe (S1, S2, MEAN_PPM, MEDIAN_PPM)

Approved by the operator (via the coordinator, 2026-12-01: "yes send that version"). Shadow only, graded nightly;
no live change until the source blend's 7-slate review.

**A correction to the premise.** The coordinator's read of the scorecard was that MEAN / MEDIAN used *our* ppm, so ppm
averaging was never tested. Checked in `dk_triangulate.py` (`recipes()`): MEAN and MEDIAN do use the mean / median of the
**sources'** ppm (all listed sources, ours included); it is COMBO and BEST (until a group's walk-forward pick moves off US)
that use our ppm, and their ppm cells do equal the US column. On two-source slates (ours + RotoWire) MEAN and MEDIAN are
identical by construction. The new recipes below are registered regardless, with the S1 / S2 ppm rule as stated.

**Recipes** (every player in the triangulation rows; points = minutes × ppm):

- **S1:** minutes = the MEAN of the available sources' minutes (ours, Gajewski, RotoWire), team-rescaled to 200 by the
  existing `_R` rescale (amendment 2026-11-30); ppm = RotoWire's where RotoWire lists him (8+ minutes), else the MEAN
  of the available sources' ppm. In/out splits (G5) follow the live blend's G5 rule (`dk_blend.g5`: sources decide, ours
  left out). G1 (all agree) = ours.
- **S2:** the same as S1, with the ppm fallback the MEDIAN instead of the mean.
- **MEAN_PPM / MEDIAN_PPM:** minutes = the MEAN (team-rescaled), ppm = the mean / median of the available sources' ppm;
  G5 = the live G5 rule; no G1 override. (The plain ppm-averaging recipes, on rescaled mean minutes.)

**Comparison, paired like for like.** Every recipe is graded beside the **live blend** (`dk_blend.blend_one`, G5
included) and **ours (US)** on the **same player rows** (the triangulation rows: not Out, some source at 10+ minutes),
and separately on the **RotoWire-covered subset** (rows where RotoWire lists him), so RotoWire's ppm edge can't be a
coverage artefact.

**Metrics,** per night on the scorecard and pooled: points MAE, minutes MAE, ppm MAE (players with 10+ actual minutes)
and points bias, by group (G1–G5) and overall; recipe − blend and recipe − US paired points-MAE differences, mean ± SE
over slates and k of n.

**Decision (at the source blend's 7-slate review):** of {live blend, S1, S2}, the one ahead on **paired points MAE**
under rule 5 (gain > 2×SE over slates and ahead on most, no other headline worse beyond noise) becomes the projection
candidate. Only slates where the blend counted (source files loaded on the page: 157555, 157384, 157386 and later)
count toward the review; earlier graded source slates (157545, 157547) are reported as context.

Per-player numbers stay in the private repo; aggregates here.

## Amendment 2026-12-01 (b): candidate set for the strengths-recipe decision

Made AFTER the 5-slate context read of the strengths recipes (3 counted slates: 157555, 157384, 157386), before any
further slate counts. Why: the registered set {live blend, S1, S2} contained a duplicate (S2 equals S1 by construction:
the median fallback only applies when RotoWire does not list the player, leaving at most ours and Gajewski, and the
median of two is their mean) and left out the mean / median ppm recipes that the original brief meant to test.

The candidate set at the blend's 7-slate review becomes {live blend, S1, MEAN_PPM, MEDIAN_PPM}; S2 is dropped as a
duplicate (still computed, not a candidate). The decision is unchanged in form: rule 5 on paired points MAE against the
live blend, over the counted slates only, with the RotoWire-covered subset reported beside it. The review should read
this amendment as made with the context numbers in view (MEAN_PPM / MEDIAN_PPM then led narrowly: 6.48 / 6.49 vs the
blend's 6.57 on the 3 counted slates).
