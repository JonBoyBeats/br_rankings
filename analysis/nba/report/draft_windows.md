# Draft windows: the forward test (from 2026-12-01)

Pre-registered in [prereg_draft_windows.md](../review/review_2026-12-01/prereg_draft_windows.md). Windows by hours before lock from inferred draft times: early 8h+, mid 3-8h, late under 3h. Target mix 45 / 15 / 40; PREVIOUS 19.9 / 8.5 / 71.6. From scripts/nba_draft_windows.py.

Forward slates so far: 0 of 10 for the review.

## Ours − field, PREVIOUS vs forward (per-slate means ± SE)

| window | period | slates | finish (lower = better) | ours better on | top-1% rate | payout/entry | our CLV Q4 | field CLV Q4 |
|---|---|---|---|---|---|---|---|---|
| early | PREVIOUS | 23 | -0.023 ± 0.021 | 14 of 23 | -0.45 ± 0.32 pts | -1.55 ± 0.87 | 50.8% | 44.5% |
| early | forward | 0 | – | – | – | – | – | – |
| mid | PREVIOUS | 16 | -0.003 ± 0.022 | 10 of 16 | -0.33 ± 0.66 pts | -1.82 ± 0.33 | 53.5% | 34.3% |
| mid | forward | 0 | – | – | – | – | – | – |
| late | PREVIOUS | 34 | -0.051 ± 0.016 | 24 of 34 | -0.04 ± 0.34 pts | +3.61 ± 4.52 | 8.0% | 6.9% |
| late | forward | 0 | – | – | – | – | – | – |
| all | PREVIOUS | 34 | -0.045 ± 0.014 | 26 of 34 | -0.11 ± 0.32 pts | +3.50 ± 4.53 | 19.7% | 24.3% |
| all | forward | 0 | – | – | – | – | – | – |

## Our mix by night

PM = ETR adherence (prereg_pm_etr.md): the share of PM decision pairs where your PM lock agrees with ETR's order, and the takes off it (untagged = off the rule; tagged = a read on an injury tag). More than 5 untagged takes is flagged from 2026-12-01 (PREVIOUS: median 90% agreement, 38 untagged takes).

| date | our teams | early | mid | late | off target | 9am refresh: refreshed / stale / can't tell | PM lock agrees with ETR | takes: untagged / tagged | note |
|---|---|---|---|---|---|---|---|---|---|
| 2026-10-20 (PREVIOUS) | 2 | 0% | 0% | 100% | **yes** | 0 / 0 / 0 | – |  /  | outside 60-80 (pulled contests only) |
| 2026-10-21 (PREVIOUS) | 41 | 46% | 0% | 54% | no | 0 / 0 / 0 | 74% | 85 / 2 | outside 60-80 (pulled contests only) |
| 2026-10-22 (PREVIOUS) | 20 | 15% | 0% | 85% | **yes** | 0 / 0 / 0 | 96% | 8 / 0 | outside 60-80 (pulled contests only) |
| 2026-10-23 (PREVIOUS) | 59 | 7% | 24% | 70% | **yes** | 10 / 0 / 4 | 85% | 60 / 0 | outside 60-80 (pulled contests only) |
| 2026-10-24 (PREVIOUS) | 40 | 0% | 0% | 100% | **yes** | 0 / 0 / 0 | 88% | 38 / 0 | outside 60-80 (pulled contests only) |
| 2026-10-25 (PREVIOUS) | 80 | 36% | 1% | 62% | **yes** | 0 / 0 / 1 | 94% | 22 / 0 |  |
| 2026-10-26 (PREVIOUS) | 98 | 41% | 20% | 39% | no | 20 / 0 / 0 | 80% | 79 / 2 | outside 60-80 (pulled contests only) |
| 2026-10-27 (PREVIOUS) | 146 | 27% | 12% | 62% | **yes** | 7 / 0 / 10 | 90% | 31 / 0 | outside 60-80 (pulled contests only) |
| 2026-10-28 (PREVIOUS) | 108 | 37% | 0% | 63% | **yes** | 0 / 0 / 0 | 77% | 102 / 21 | outside 60-80 (pulled contests only) |
| 2026-10-29 (PREVIOUS) | 93 | 19% | 0% | 81% | **yes** | 0 / 0 / 0 | 94% | 28 / 1 | outside 60-80 (pulled contests only) |
| 2026-10-30 (PREVIOUS) | 166 | 22% | 4% | 75% | **yes** | 0 / 0 / 6 | 90% | 40 / 1 | outside 60-80 (pulled contests only) |
| 2026-10-31 (PREVIOUS) | 39 | 8% | 41% | 51% | **yes** | 1 / 0 / 15 | 86% | 51 / 4 | outside 60-80 (pulled contests only) |
| 2026-11-01 (PREVIOUS) | 40 | 0% | 10% | 90% | **yes** | 0 / 0 / 4 | 93% | 27 / 2 | outside 60-80 (pulled contests only) |
| 2026-11-02 (PREVIOUS) | 66 | 29% | 14% | 58% | **yes** | 2 / 2 / 5 | 81% | 74 / 13 |  |
| 2026-11-04 (PREVIOUS) | 85 | 60% | 11% | 29% | no | 3 / 5 / 1 | 86% | 71 / 0 | outside 60-80 (pulled contests only) |
| 2026-11-05 (PREVIOUS) | 58 | 34% | 17% | 48% | no | 2 / 0 / 8 | 98% | 7 / 0 | outside 60-80 (pulled contests only) |
| 2026-11-06 (PREVIOUS) | 85 | 34% | 0% | 66% | **yes** | 0 / 0 / 0 | 88% | 51 / 0 | outside 60-80 (pulled contests only) |
| 2026-11-07 (PREVIOUS) | 40 | 25% | 0% | 75% | **yes** | 0 / 0 / 0 | 99% | 5 / 0 | outside 60-80 (pulled contests only) |
| 2026-11-08 (PREVIOUS) | 40 | 0% | 0% | 100% | **yes** | 0 / 0 / 0 | 96% | 18 / 0 | outside 60-80 (pulled contests only) |
| 2026-11-09 (PREVIOUS) | 79 | 25% | 22% | 53% | **yes** | 0 / 0 / 17 | 92% | 30 / 1 |  |
| 2026-11-10 (PREVIOUS) | 80 | 38% | 0% | 62% | **yes** | 0 / 0 / 0 | 95% | 23 / 0 |  |
| 2026-11-11 (PREVIOUS) | 76 | 0% | 43% | 57% | **yes** | 7 / 4 / 22 | 82% | 81 / 4 |  |
| 2026-11-12 (PREVIOUS) | 78 | 37% | 13% | 50% | no | 6 / 1 / 3 | 96% | 15 / 1 |  |
| 2026-11-13 (PREVIOUS) | 96 | 19% | 2% | 79% | **yes** | 0 / 0 / 2 | 86% | 54 / 0 | outside 60-80 (pulled contests only) |
| 2026-11-14 (PREVIOUS) | 6 | 0% | 0% | 100% | **yes** | 0 / 0 / 0 | 91% | 42 / 2 | outside 60-80 (pulled contests only) |
| 2026-11-16 (PREVIOUS) | 99 | 25% | 0% | 75% | **yes** | 0 / 0 / 0 | 88% | 49 / 2 | outside 60-80 (pulled contests only) |
| 2026-11-17 (PREVIOUS) | 77 | 39% | 0% | 61% | **yes** | 0 / 0 / 0 | 93% | 36 / 0 |  |
| 2026-11-18 (PREVIOUS) | 89 | 33% | 0% | 67% | **yes** | 0 / 0 / 0 | 88% | 49 / 0 | outside 60-80 (pulled contests only) |
| 2026-11-19 (PREVIOUS) | 39 | 0% | 26% | 74% | **yes** | 8 / 0 / 2 | 84% | 76 / 0 | outside 60-80 (pulled contests only) |
| 2026-11-20 (PREVIOUS) | 50 | 0% | 30% | 70% | **yes** | 0 / 4 / 11 | 87% | 40 / 7 | outside 60-80 (pulled contests only) |
| 2026-11-22 (PREVIOUS) | 18 | 0% | 0% | 100% | **yes** | 0 / 0 / 0 | 92% | 23 / 6 | outside 60-80 (pulled contests only) |
| 2026-11-23 (PREVIOUS) | 48 | 21% | 0% | 79% | **yes** | 0 / 0 / 0 | 93% | 30 / 1 | outside 60-80 (pulled contests only) |
| 2026-11-24 (PREVIOUS) | 20 | 0% | 0% | 100% | **yes** | 0 / 0 / 0 | 97% | 10 / 1 | outside 60-80 (pulled contests only) |
| 2026-11-30 (PREVIOUS) | 20 | 0% | 0% | 100% | **yes** | 0 / 0 / 0 | 91% | 38 / 0 | outside 60-80 (pulled contests only) |

## CLV per pick by band, forward (ours / field)

| window | top 12 | top 36 | top 60 | full |
|---|---|---|---|---|
| early | – | – | – | – |
| mid | – | – | – | – |
| late | – | – | – | – |
| all | – | – | – | – |

DK Battle Royale: the DK exports have no draft times or at-pick ADP, so no by-window split from them (all late by plan).
