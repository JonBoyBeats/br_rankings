# CBB contest selection: where the money leaks (2026-12-02)

Operator-approved study, analysis only; proposals are the operator's call. Modelled on the NBA review's section 11
(analysis/nba/review, `scripts/nba_review_s11.py`, 152382c).

## Pre-registration (committed before any number below was computed)

**Question.** Our CBB entries beat the field's expectation at every finish level (results.json, season: top 1% 1.7% vs
1.2%, top 10% 11.3% vs 10.1%, cash 26.0% vs 23.6%), yet the season is −$291 / −20.5% ROI. Where does the money leak?

**Data.** Every contest we entered with a committed standings file (analysis/cbb/dk/standings) and a payout table
(the slate's lobby record in the mirror's dk_cbb_morning.json, else contests_supplement.json, as dk_eval's
`contest_info`). DraftKings standings carry no winnings column, so a contest with no payout table is excluded and
listed, not reconstructed. Fees and dollars back come from eval.csv's `mine` rows (the same as Results). Our entries
are labelled "us". Type = scripts/dk_contest_type.py.

**Luck removed (as NBA s11).** Skill sample = the finish percentiles of all our entries over the season,
u = (rank − 1) / (n − 1). A group's luck-removed ROI = the fee-weighted mean over its contests of
E[payout(u)] / fee − 1, with each contest's own payout curve (place = round(u·(n−1)) + 1; ties not split).
80% range: 200 resamples of nights (slates) with replacement, seed 11. Luck = realized − luck-removed.
Field baseline = prize pool / (entries × fee) − 1 (= −rake). Our edge = luck-removed − baseline.

**Cuts.**
- contest type (main / flagship / qualifier / other);
- fee band ($0.25 or less, $0.26–$1, $1.01–$5, $5.01–$20, over $20);
- field size (under 100, 100–499, 500–999, 1,000+);
- entries per contest (1 / 2–19 / 20+), plus the last 7 20+ nights;
- rake (under 13%, 13–15%, over 15%);
- payout shape: share of the prize pool to 1st (under 10%, 10–20%, over 20%);
- hand builds vs page (eval.csv `hand_entries` rows; graded apart).
Per cut: contests / entries / nights, fees, net, realized ROI, luck-removed ROI (80% range), luck gap, field baseline,
our edge, and our mean finish percentile vs the field's 0.5.

**Skill vs mix.** Our season finish-percentile sample played (a) in each contest type alone (fee-weighted as entered),
(b) in a mains-only mix (our actual mains, each at its own fees), (c) in the actual mix. Decomposition of the −20.5%:
rake (field baseline of our mix), skill (luck-removed − baseline), luck (realized − luck-removed).

**Tags (process.md rule 5).** A group difference vs mains is PROVEN when its 80% range excludes 0 and it holds on
≥ 10 nights; DIRECTIONAL when the point estimate is consistent with ≥ 60% of nights in the direction and a sensible
mechanism (rake, payout shape); otherwise NOISE. Fewer than 5 nights: "too few nights". No proposal ships without
the operator.
