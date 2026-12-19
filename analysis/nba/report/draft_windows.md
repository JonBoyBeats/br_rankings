# Draft windows: the forward test (from 2026-12-01)

Pre-registered in [prereg_draft_windows.md](../review/review_2026-12-01/prereg_draft_windows.md). Windows by hours before lock from inferred draft times: early 8h+, mid 3-8h, late under 3h. Target mix 45 / 15 / 40; PREVIOUS 19.9 / 8.5 / 71.6. From scripts/nba_draft_windows.py.

Forward slates so far: 13 of 10 for the review.

## Ours − field, PREVIOUS vs forward (per-slate means ± SE)

| window | period | slates | finish (lower = better) | ours better on | top-1% rate | payout/entry | our CLV Q4 | field CLV Q4 |
|---|---|---|---|---|---|---|---|---|
| early | PREVIOUS | 23 | -0.023 ± 0.021 | 14 of 23 | -0.45 ± 0.32 pts | -1.55 ± 0.87 | 50.8% | 44.5% |
| early | forward | 8 | -0.078 ± 0.053 | 5 of 8 | -1.03 ± 0.05 pts | -0.65 ± 1.18 | 47.9% | 41.1% |
| mid | PREVIOUS | 16 | -0.003 ± 0.022 | 10 of 16 | -0.33 ± 0.66 pts | -1.82 ± 0.33 | 53.5% | 34.3% |
| mid | forward | 4 | -0.202 ± 0.090 | 4 of 4 | +25.17 ± 21.34 pts | +251.69 ± 219.69 | 40.2% | 26.9% |
| late | PREVIOUS | 34 | -0.051 ± 0.016 | 24 of 34 | -0.04 ± 0.34 pts | +3.61 ± 4.52 | 8.0% | 6.9% |
| late | forward | 12 | -0.021 ± 0.036 | 6 of 12 | -0.09 ± 0.54 pts | -1.60 ± 0.63 | 15.1% | 10.0% |
| all | PREVIOUS | 34 | -0.045 ± 0.014 | 26 of 34 | -0.11 ± 0.32 pts | +3.50 ± 4.53 | 19.7% | 24.3% |
| all | forward | 13 | -0.046 ± 0.032 | 8 of 13 | -0.12 ± 0.49 pts | +0.96 ± 2.28 | 22.9% | 23.4% |

## Our mix by night

PM = ETR adherence (prereg_pm_etr.md): the share of PM decision pairs where your PM lock agrees with ETR's order, and the takes off it (untagged = off the rule; tagged = a read on an injury tag). More than 5 untagged takes is flagged from 2026-12-01 (PREVIOUS: median 94% agreement, 22 untagged takes; pairs inside one whole number of ETR in one tier never count).

| date | our teams | early | mid | late | off target | 9am refresh: refreshed / stale / can't tell | PM lock agrees with ETR | takes: untagged / tagged | note |
|---|---|---|---|---|---|---|---|---|---|
| 2026-10-20 (PREVIOUS) | 2 | 0% | 0% | 100% | **yes** | 0 / 0 / 0 | – |  /  | outside 60-80 (pulled contests only) |
| 2026-10-21 (PREVIOUS) | 41 | 46% | 0% | 54% | no | 0 / 0 / 0 | 78% | 63 / 2 | outside 60-80 (pulled contests only) |
| 2026-10-22 (PREVIOUS) | 20 | 15% | 0% | 85% | **yes** | 0 / 0 / 0 | 97% | 6 / 0 | outside 60-80 (pulled contests only) |
| 2026-10-23 (PREVIOUS) | 59 | 7% | 24% | 70% | **yes** | 10 / 0 / 4 | 87% | 43 / 0 | outside 60-80 (pulled contests only) |
| 2026-10-24 (PREVIOUS) | 40 | 0% | 0% | 100% | **yes** | 0 / 0 / 0 | 92% | 23 / 0 | outside 60-80 (pulled contests only) |
| 2026-10-25 (PREVIOUS) | 80 | 36% | 1% | 62% | **yes** | 0 / 0 / 1 | 95% | 17 / 0 |  |
| 2026-10-26 (PREVIOUS) | 98 | 41% | 20% | 39% | no | 20 / 0 / 0 | 84% | 58 / 2 | outside 60-80 (pulled contests only) |
| 2026-10-27 (PREVIOUS) | 146 | 27% | 12% | 62% | **yes** | 7 / 0 / 10 | 92% | 21 / 0 | outside 60-80 (pulled contests only) |
| 2026-10-28 (PREVIOUS) | 108 | 37% | 0% | 63% | **yes** | 0 / 0 / 0 | 79% | 88 / 6 | outside 60-80 (pulled contests only) |
| 2026-10-29 (PREVIOUS) | 93 | 19% | 0% | 81% | **yes** | 0 / 0 / 0 | 95% | 22 / 1 | outside 60-80 (pulled contests only) |
| 2026-10-30 (PREVIOUS) | 166 | 22% | 4% | 75% | **yes** | 0 / 0 / 6 | 91% | 34 / 1 | outside 60-80 (pulled contests only) |
| 2026-10-31 (PREVIOUS) | 39 | 8% | 41% | 51% | **yes** | 1 / 0 / 15 | 95% | 16 / 3 | outside 60-80 (pulled contests only) |
| 2026-11-01 (PREVIOUS) | 40 | 0% | 10% | 90% | **yes** | 0 / 0 / 4 | 94% | 20 / 2 | outside 60-80 (pulled contests only) |
| 2026-11-02 (PREVIOUS) | 66 | 29% | 14% | 58% | **yes** | 2 / 2 / 5 | 85% | 51 / 10 |  |
| 2026-11-04 (PREVIOUS) | 85 | 60% | 11% | 29% | no | 3 / 5 / 1 | 96% | 20 / 0 | outside 60-80 (pulled contests only) |
| 2026-11-05 (PREVIOUS) | 58 | 34% | 17% | 48% | no | 2 / 0 / 8 | 99% | 4 / 0 | outside 60-80 (pulled contests only) |
| 2026-11-06 (PREVIOUS) | 85 | 34% | 0% | 66% | **yes** | 0 / 0 / 0 | 89% | 42 / 0 | outside 60-80 (pulled contests only) |
| 2026-11-07 (PREVIOUS) | 40 | 25% | 0% | 75% | **yes** | 0 / 0 / 0 | 99% | 4 / 0 | outside 60-80 (pulled contests only) |
| 2026-11-08 (PREVIOUS) | 40 | 0% | 0% | 100% | **yes** | 0 / 0 / 0 | 97% | 12 / 0 | outside 60-80 (pulled contests only) |
| 2026-11-09 (PREVIOUS) | 79 | 25% | 22% | 53% | **yes** | 0 / 0 / 17 | 95% | 18 / 0 |  |
| 2026-11-10 (PREVIOUS) | 80 | 38% | 0% | 62% | **yes** | 0 / 0 / 0 | 87% | 52 / 0 |  |
| 2026-11-11 (PREVIOUS) | 76 | 0% | 43% | 57% | **yes** | 7 / 4 / 22 | 83% | 68 / 4 |  |
| 2026-11-12 (PREVIOUS) | 78 | 37% | 13% | 50% | no | 6 / 1 / 3 | 97% | 10 / 1 |  |
| 2026-11-13 (PREVIOUS) | 96 | 19% | 2% | 79% | **yes** | 0 / 0 / 2 | 89% | 41 / 0 | outside 60-80 (pulled contests only) |
| 2026-11-14 (PREVIOUS) | 6 | 0% | 0% | 100% | **yes** | 0 / 0 / 0 | 94% | 25 / 2 | outside 60-80 (pulled contests only) |
| 2026-11-16 (PREVIOUS) | 99 | 25% | 0% | 75% | **yes** | 0 / 0 / 0 | 90% | 38 / 2 | outside 60-80 (pulled contests only) |
| 2026-11-17 (PREVIOUS) | 77 | 39% | 0% | 61% | **yes** | 0 / 0 / 0 | 94% | 28 / 0 |  |
| 2026-11-18 (PREVIOUS) | 89 | 33% | 0% | 67% | **yes** | 0 / 0 / 0 | 95% | 19 / 0 | outside 60-80 (pulled contests only) |
| 2026-11-19 (PREVIOUS) | 39 | 0% | 26% | 74% | **yes** | 8 / 0 / 2 | 97% | 13 / 0 | outside 60-80 (pulled contests only) |
| 2026-11-20 (PREVIOUS) | 50 | 0% | 30% | 70% | **yes** | 0 / 4 / 11 | 90% | 29 / 7 | outside 60-80 (pulled contests only) |
| 2026-11-22 (PREVIOUS) | 18 | 0% | 0% | 100% | **yes** | 0 / 0 / 0 | 94% | 15 / 5 | outside 60-80 (pulled contests only) |
| 2026-11-23 (PREVIOUS) | 48 | 21% | 0% | 79% | **yes** | 0 / 0 / 0 | 97% | 13 / 1 | outside 60-80 (pulled contests only) |
| 2026-11-24 (PREVIOUS) | 20 | 0% | 0% | 100% | **yes** | 0 / 0 / 0 | 99% | 4 / 0 | outside 60-80 (pulled contests only) |
| 2026-11-30 (PREVIOUS) | 20 | 0% | 0% | 100% | **yes** | 0 / 0 / 0 | 93% | 30 / 0 | outside 60-80 (pulled contests only) |
| 2026-12-01 | 7 | 14% | 0% | 86% | **yes** | 0 / 0 / 0 | 100% | 1 / 0 | outside 60-80 (pulled contests only) |
| 2026-12-02 | 2 | 0% | 0% | 100% | **yes** | 0 / 0 / 0 | 98% **off rule** | 9 / 0 | outside 60-80 (pulled contests only) |
| 2026-12-03 | 20 | 50% | 0% | 50% | no | 0 / 0 / 0 | 97% | 5 / 5 | outside 60-80 (pulled contests only) |
| 2026-12-04 | 35 | 40% | 3% | 57% | **yes** | 0 / 0 / 1 | 97% **off rule** | 6 / 0 | outside 60-80 (pulled contests only) |
| 2026-12-05 | 49 | 0% | 51% | 49% | **yes** | 18 / 0 / 7 | 96% **off rule** | 10 / 0 | outside 60-80 (pulled contests only) |
| 2026-12-06 | 30 | 0% | 0% | 100% | **yes** | 0 / 0 / 0 | 99% | 3 / 0 | outside 60-80 (pulled contests only) |
| 2026-12-07 | 57 | 65% | 0% | 35% | **yes** | 0 / 0 / 0 | 96% **off rule** | 17 / 2 | outside 60-80 (pulled contests only) |
| 2026-12-08 | 45 | 33% | 0% | 67% | **yes** | 0 / 0 / 0 | 98% | 1 / 2 | outside 60-80 (pulled contests only) |
| 2026-12-10 | 40 | 50% | 50% | 0% | **yes** | 18 / 0 / 2 | 98% | 3 / 0 | outside 60-80 (pulled contests only) |
| 2026-12-15 | 20 | 50% | 0% | 50% | no | 0 / 0 / 0 | 84% **off rule** | 38 / 1 | outside 60-80 (pulled contests only) |
| 2026-12-16 | 29 | 7% | 24% | 69% | **yes** | 0 / 0 / 7 | 98% **off rule** | 7 / 1 | outside 60-80 (pulled contests only) |
| 2026-12-17 | 20 | 0% | 0% | 100% | **yes** | 0 / 0 / 0 | 100% | 0 / 0 | outside 60-80 (pulled contests only) |
| 2026-12-18 | 20 | 0% | 0% | 100% | **yes** | 0 / 0 / 0 | 98% | 3 / 3 | outside 60-80 (pulled contests only) |

## CLV per pick by band, forward (ours / field)

| window | top 12 | top 36 | top 60 | full |
|---|---|---|---|---|
| early | +0.07 / +0.14 | +0.19 / +0.16 | +0.19 / +0.15 | +0.19 / +0.15 |
| mid | +0.12 / +0.08 | +0.28 / +0.15 | +0.27 / +0.14 | +0.27 / +0.14 |
| late | +0.01 / +0.01 | +0.04 / +0.03 | +0.04 / +0.03 | +0.04 / +0.03 |
| all | +0.05 / +0.06 | +0.08 / +0.10 | +0.08 / +0.10 | +0.08 / +0.10 |

DK Battle Royale: the DK exports have no draft times or at-pick ADP, so no by-window split from them (all late by plan).
