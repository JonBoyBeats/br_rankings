# DK Battle Royale: calibrating the live sim's spread

Replayed at the tip on each banked final (ETR's at-lock projection, sd = K x sqrt(projection), best ball, 300 runs). Lower Brier and log loss are better; for lineups given a 5%+ top-1% chance, predicted should match actual. The Live page keeps Underdog's K (3.0 pre-game, 2.0 from the half) until several slates agree on a DK value.

| date | contest | K | Brier | log loss | lineups at 5%+ | predicted | actual |
|---|---|---|---|---|---|---|---|
| 2026-11-30 | 50K-Special | 1.5 | 0.01014 | 0.0597 | 59 | 6.8% | 3.4% |
| 2026-11-30 | 50K-Special | 1.8 | 0.01012 | 0.0591 | 38 | 6.5% | 2.6% |
| 2026-11-30 | 50K-Special | 2.2 | 0.01011 | 0.0578 | 21 | 6.1% | 4.8% |
| 2026-11-30 | 50K-Special | 2.6 | 0.01011 | 0.0578 | 12 | 6.0% | 0.0% |
| 2026-11-30 | 50K-Special | 3 | 0.01010 | 0.0573 | 9 | 5.5% | 0.0% |
| 2026-11-30 | 5K-Zone | 1.5 | 0.01010 | 0.0684 | 43 | 7.6% | 4.7% |
| 2026-11-30 | 5K-Zone | 1.8 | 0.01014 | 0.0690 | 38 | 6.8% | 5.3% |
| 2026-11-30 | 5K-Zone | 2.2 | 0.01016 | 0.0689 | 30 | 6.3% | 6.7% |
| 2026-11-30 | 5K-Zone | 2.6 | 0.01018 | 0.0692 | 20 | 6.0% | 10.0% |
| 2026-11-30 | 5K-Zone | 3 | 0.01021 | 0.0695 | 13 | 6.1% | 7.7% |
