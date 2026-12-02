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

## Results (run 2026-12-02; `contest_selection_2026-12-02/cs.py`, output `cs.out` / `cs.json`)

**Coverage.** 93 contests on 21 slates, 929 entries, $1,291 fees. 10 contests have no payout table in the mirror
(listed in `cs.out`) and are left out, so realized ROI on the covered set is **−12.7%**, not the season's −20.5%.
Our mean finish percentile: 0.473 (field 0.500). Field baseline uses the standings field (entries × fee).

**Verdict table** (luck-removed = our whole-season finishes through each group's own payout curves, fee-weighted;
80% range from 200 night resamples, seed 11; "vs mains" is the paired difference against our mains).

| cut | group | fees | net | realized | luck-removed (80%) | luck | finish pct | vs mains (80%) | tag |
|---|---|---|---|---|---|---|---|---|---|
| type | main | $386 | +102 | +27% | +31% (−7 to +73) | −4 pts | 0.47 | – | base |
| type | flagship | $705 | −510 | −72% | +21% (−18 to +64) | −93 pts | 0.54 | −10% (−12 to −8) | PROVEN worse |
| type | qualifier | $200 | +244 | +122% | −17% (−46 to +17) | +139 pts | 0.70 | −48% (−66 to −31) | PROVEN worse |
| fee | $0.26–$1 | $285 | +105 | +37% | +34% | +3 pts | 0.47 | +3% (+1 to +5) | PROVEN better |
| fee | $5.01–$20 | $860 | −246 | −29% | +14% | −42 pts | 0.59 | −18% (−21 to −14) | PROVEN worse |
| size | 100–499 | $684 | −458 | −67% | +19% | −86 pts | 0.50 | −12% (−14 to −10) | PROVEN worse |
| size | 1,000+ | $210 | +135 | +64% | +38% | +26 pts | 0.49 | +7% (+3 to +12) | PROVEN better |
| entries | 2–19 | $717 | −367 | −51% | +23% | −74 pts | 0.47 | −8% (−10 to −6) | PROVEN worse |
| entries | 20+ | $280 | +11 | +4% | +33% | −29 pts | 0.48 | +2% (+1 to +4) | PROVEN better |
| shape | 1st over 20% | $845 | −231 | −27% | +14% | −41 pts | 0.59 | −17% (−20 to −14) | PROVEN worse |

Full tables for every cut (including rake, $0.25-or-less, $1.01–$5, under 100, 500–999, 1 entry) are in `cs.out`.
Last 7 slates with a 20+ contest: 19 contests, $185 fees, net −36, realized −20%, luck-removed +32%, finish pct 0.47.
Hand builds: 1 lineup, $20, won $0 — too few to read.

**Skill vs mix.** Actual mix: realized −12.7% = rake (field baseline −6.4%) + skill (edge +24.6 pts) + luck (−30.8 pts);
luck-removed +18.2% (−18.7 to +59.9). The same season of finishes played only in our mains: +31.1% (−7.4 to +73.4);
only flagships: +21.0%; only qualifiers: −17.0%.

**Plain read.**
1. **The money leaked through luck, concentrated in flagships.** Flagships ($5–$20, top-heavy, 100–499 fields) took
   $705 of $1,291 in fees and lost $510; their luck gap is −93 pts. With ~3 entries a night in a top-heavy curve,
   a season of 53 entries mostly misses the top few places — that is variance, not a negative-EV contest.
2. **Luck removed, every type but qualifiers is positive.** Our finishes earn +31% in mains and +21% in flagships;
   the whole mix is +18% with rake already paid. The skill edge (+25 pts) is real at the point estimate; the 80%
   ranges still cross 0, so it is DIRECTIONAL at the season level, not PROVEN.
3. **The same finishes pay best in mains, large fields and 20+ entries** (+7 pts for 1,000+ fields, +2 for 20+
   entries, +3 for $0.26–$1). Top-heavy, mid-size, higher-fee rooms convert the same finish profile to less money.
4. **Qualifiers ran lucky (+139 pts) but are negative luck-removed (−17%)** — consistent with the pause. Their
   field baseline (+28%) is an overlay/ticket-valuation artefact, so their edge figure is not meaningful.
5. **Our finishes were worse in flagships (pct 0.54) than in mains (0.47).** Whether that is skill (a different
   field) or 53 entries of noise cannot be separated here; it is the one open question for flagship sizing.

**Caveats.** Every PROVEN tag above is a paired comparison of one finish sample through two payout curves — it
measures how each curve converts *our* finish distribution, a mechanical mix effect, not new evidence of skill.
The "own-finishes ROI" column in `cs.out` crosses each group's finishes with all of that group's curves; for
small or mixed groups it is dominated by one or two top finishes and should not be read as a ranking.
Proposals (sizing flagships down, keeping mains / 20+ / $0.26–$1, keeping qualifiers paused) are the operator's call.
