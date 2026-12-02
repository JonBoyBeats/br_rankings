# Pre-registration: review sections 11 (contest selection) and 12 (live sim calibration) (2026-12-02, before any result)

The operator approved running both (relayed 2026-12-02). Analysis only; tags per process.md rule 5.

## Section 11: which contests make money once luck is taken out (Underdog; `scripts/nba_review_s11.py`)

**Data:**

- Every Underdog main-slate contest on file (all sizes), and our teams in them.
- **Fee:** `nba_money.fee_of` (the confirmed fee table; otherwise the pool per entry).
- **Payout by place:** each contest's own field export.

**Groups:**

- contest type: the flagships (the main-slate tournament of each night) against each named side contest (The Layup Line,
  Buzzer Beater, The Alley-oop, Heat Check, The Crossover, Pick & Roll);
- fee: $3-5 / $10-25 / $100;
- size: under 2,000 entries / 2,000-10,000 / over 10,000;
- pod size: 4 / 6.

**Measures:**

1. **Realized:** entries, fees, winnings, net $, ROI. Per night ROI, mean ± SE over nights, k of n nights in profit.
2. **Luck removed:** our season skill applied to each contest's payout structure.
   - Our skill is the finish-percentile sample of all our teams this season.
   - A contest's expected payout per entry is the mean over that sample of its payout at the place each percentile
     lands on (place = 1 + percentile × (entries − 1)).
   - **Luck-removed ROI** = expected payout / fee − 1, pooled by group (fee-weighted).
   - **Field baseline:** prizes / (entries × fee) − 1 (the rake an average entry pays).
   - **Our edge** = luck-removed ROI − field baseline.
   - **Ranges:** an 80% range from resampling nights for the skill sample.
3. **Our volume mix** by group (share of our fees).

**Decision rule (a proposal only):** a group is "favoured" when its luck-removed ROI beats the flagships' with the 80%
range of the difference clear of 0, on at least 5 nights of that contest on file. A group is "avoid" on the reverse.
Otherwise NOISE. Realized ROI is context, not the verdict.

## Section 12: is the Live page's sim calibrated? (`scripts/nba_review_s12.py`)

**Data:** `analysis/nba/contests/live_calibration.json`, written nightly by `scripts/nba_live_calibration.py`.

- Each night's flagship is replayed at tip, end of Q1, the half and end of Q3.
- The sim's top-1% chance for every lineup, and where the lineup actually finished.
- Spread K 1.6 / 2.0 / 3.0; "usual" from the morning file or from ETR.

**The page's settings:** K 3.0 at tip and end of Q1; K 2.0 at the half and end of Q3.

**Measures, at each stop point and usual source:**

1. **Reliability at the page's K:** pooled predicted against actual top-1% rate by predicted band.
   - Calibration ratio = actual / predicted over lineups predicted 2%+ (the zone the page colours).
   - Per-night ratios give mean ± SE and k of n.
2. **The best K:** per-night log loss per lineup for each K.
   - The page's K minus each other K, per night: mean ± SE, k of n.
   - Our own lineups beside it, from the mine log loss.

**Decision rules (proposals only):**

- **A K change** at a stop point is proposed when another K has lower log loss than the page's: PROVEN (beyond 2 SE, on
  most nights) or DIRECTIONAL (60%+ of nights).
- **Over- / under-confidence** is flagged when the pooled calibration ratio for 2%+ lineups falls outside 0.7-1.3, on
  300+ lineups, and per-night ratios sit on the same side on 60%+ of nights.
- **DK:** its own calibration file covers 1 slate. Reported, not decided.
