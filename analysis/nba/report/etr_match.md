# Our morning Proj vs ETR's final upload, against ADP

Written nightly by scripts/nba_etr_match.py (its docstring has the definitions). Value = projection minus the average of the 6 players nearest by morning ADP, for ours at Lock AM and for ETR's last upload before lock (its first carries a random multiplier); the top 60 by ADP graded (40 on a 4-drafter slate), in four groups: the elite (ETR's top 2-4, cut at the biggest drop), then next / middle / 6th round on by morning ADP: under 19, 19-31 and 32 on with 6 drafters; under 13, 13-20 and 21 on with 4. 27 slates, 2026-10-28 to 2026-12-04. Rookie gap: ETR's value minus ours for players with no last season (+: we're lower); the board averages their last 3 ETR nights from 2026-11-07.

## Season

| | players | corr | direction (ETR 2+ off ADP) | ETR's top 5 we had above | ETR's bottom 5 we had below | big misses (3+) | CLV ours / ETR | rookie gap (n) |
|---|---|---|---|---|---|---|---|---|
| elite | 76 | 0.85 | 52/55 (95%) | 33/34 (97%) | - | 24 (32%) | 0.02 / 0.00 | - (0) |
| next | 363 | 0.62 | 145/174 (83%) | 15/16 (94%) | 24/27 (89%) | 88 (24%) | 0.20 / 0.52 | +1.2 (25) |
| middle | 313 | 0.62 | 109/122 (89%) | 11/12 (92%) | 14/14 (100%) | 73 (23%) | 0.20 / 0.54 | +2.2 (24) |
| 6th round on | 763 | 0.77 | 374/436 (86%) | 66/73 (90%) | 93/94 (99%) | 225 (29%) | 0.07 / 0.26 | +0.6 (38) |
| **all** | 1515 | 0.76 | 680/787 (86%) | 125/135 (93%) | 131/135 (97%) | 410 (27%) | 0.11 / 0.30 | +1.2 (87) |

## Last 7 slates

| | players | corr | direction (ETR 2+ off ADP) | ETR's top 5 we had above | ETR's bottom 5 we had below | big misses (3+) | CLV ours / ETR | rookie gap (n) |
|---|---|---|---|---|---|---|---|---|
| elite | 22 | 0.86 | 13/15 (87%) | 8/9 (89%) | - | 9 (41%) | -0.11 / -0.06 | - (0) |
| next | 88 | 0.62 | 39/44 (89%) | 4/5 (80%) | 7/7 (100%) | 23 (26%) | 0.20 / 0.43 | +0.8 (6) |
| middle | 76 | 0.67 | 27/29 (93%) | 6/6 (100%) | 4/4 (100%) | 17 (22%) | 0.27 / 0.59 | +0.7 (2) |
| 6th round on | 192 | 0.74 | 99/112 (88%) | 14/15 (93%) | 23/24 (96%) | 67 (35%) | 0.04 / 0.26 | -0.3 (11) |
| **all** | 378 | 0.74 | 178/200 (89%) | 32/35 (91%) | 34/35 (97%) | 116 (31%) | 0.10 / 0.31 | +0.1 (19) |

## Rookies (no last season), before and after the last-3 average

| | n | ETR minus ours | big misses |
|---|---|---|---|
| before 2026-11-07 | 25 | +2.78 | 9 |
| from 2026-11-07 | 62 | +0.61 | 15 |

## By slate

| | players | corr | direction (ETR 2+ off ADP) | ETR's top 5 we had above | ETR's bottom 5 we had below | big misses (3+) | CLV ours / ETR | rookie gap (n) |
|---|---|---|---|---|---|---|---|---|
| 2026-10-28 (6 drafters) | 60 | 0.79 | 20/22 (91%) | 4/5 (80%) | 5/5 (100%) | 15 (25%) | 0.07 / 0.38 | +4.8 (3) |
| 2026-10-29 (4 drafters) | 40 | 0.79 | 18/21 (86%) | 4/5 (80%) | 5/5 (100%) | 6 (15%) | 0.29 / 0.45 | +2.6 (2) |
| 2026-10-30 (6 drafters) | 60 | 0.81 | 30/34 (88%) | 5/5 (100%) | 5/5 (100%) | 16 (27%) | 0.35 / 0.39 | +2.7 (4) |
| 2026-10-31 (6 drafters) | 60 | 0.64 | 26/30 (87%) | 5/5 (100%) | 5/5 (100%) | 12 (20%) | 0.21 / 0.30 | +1.0 (3) |
| 2026-11-01 (4 drafters) | 40 | 0.73 | 16/20 (80%) | 5/5 (100%) | 5/5 (100%) | 12 (30%) | 0.30 / 0.37 | +2.5 (2) |
| 2026-11-02 (6 drafters) | 60 | 0.63 | 24/29 (83%) | 5/5 (100%) | 4/5 (80%) | 15 (25%) | 0.14 / 0.34 | +3.0 (4) |
| 2026-11-04 (6 drafters) | 60 | 0.54 | 21/25 (84%) | 4/5 (80%) | 4/5 (80%) | 18 (30%) | 0.02 / 0.47 | +4.4 (3) |
| 2026-11-05 (4 drafters) | 40 | 0.80 | 19/24 (79%) | 4/5 (80%) | 5/5 (100%) | 9 (22%) | 0.31 / 0.30 | +1.5 (1) |
| 2026-11-06 (6 drafters) | 60 | 0.85 | 24/28 (86%) | 5/5 (100%) | 5/5 (100%) | 10 (17%) | 0.13 / 0.21 | +1.2 (3) |
| 2026-11-07 (6 drafters) | 60 | 0.86 | 34/36 (94%) | 5/5 (100%) | 5/5 (100%) | 14 (23%) | 0.34 / 0.39 | +0.0 (4) |
| 2026-11-08 (6 drafters) | 57 | 0.84 | 30/34 (88%) | 5/5 (100%) | 5/5 (100%) | 19 (33%) | 0.14 / 0.40 | +0.6 (5) |
| 2026-11-09 (6 drafters) | 60 | 0.81 | 33/36 (92%) | 4/5 (80%) | 5/5 (100%) | 15 (25%) | 0.04 / 0.30 | +0.6 (3) |
| 2026-11-10 (6 drafters) | 60 | 0.88 | 25/29 (86%) | 5/5 (100%) | 5/5 (100%) | 12 (20%) | 0.12 / 0.28 | +1.1 (4) |
| 2026-11-11 (6 drafters) | 60 | 0.80 | 28/31 (90%) | 5/5 (100%) | 5/5 (100%) | 13 (22%) | 0.07 / 0.30 | +0.8 (6) |
| 2026-11-12 (6 drafters) | 60 | 0.62 | 24/29 (83%) | 5/5 (100%) | 4/5 (80%) | 18 (30%) | 0.07 / 0.43 | -0.9 (2) |
| 2026-11-13 (6 drafters) | 60 | 0.64 | 20/23 (87%) | 4/5 (80%) | 5/5 (100%) | 20 (33%) | -0.08 / 0.33 | +1.7 (4) |
| 2026-11-16 (6 drafters) | 60 | 0.80 | 25/29 (86%) | 5/5 (100%) | 5/5 (100%) | 11 (18%) | 0.28 / 0.30 | +1.4 (3) |
| 2026-11-17 (6 drafters) | 60 | 0.86 | 31/38 (82%) | 5/5 (100%) | 5/5 (100%) | 14 (23%) | 0.05 / 0.22 | +0.7 (3) |
| 2026-11-18 (6 drafters) | 60 | 0.56 | 23/30 (77%) | 5/5 (100%) | 5/5 (100%) | 22 (37%) | -0.08 / 0.19 | +1.7 (5) |
| 2026-11-19 (6 drafters) | 60 | 0.72 | 31/39 (79%) | 4/5 (80%) | 5/5 (100%) | 23 (38%) | 0.01 / 0.29 | +0.3 (4) |
| 2026-11-20 (6 drafters) | 60 | 0.65 | 25/27 (93%) | 5/5 (100%) | 5/5 (100%) | 19 (32%) | 0.12 / 0.35 | -0.0 (3) |
| 2026-11-23 (6 drafters) | 60 | 0.92 | 36/37 (97%) | 5/5 (100%) | 5/5 (100%) | 11 (18%) | 0.12 / 0.26 | +0.1 (4) |
| 2026-11-30 (6 drafters) | 60 | 0.52 | 30/39 (77%) | 4/5 (80%) | 5/5 (100%) | 24 (40%) | 0.22 / 0.50 | +1.9 (3) |
| 2026-12-01 (6 drafters) | 60 | 0.73 | 25/26 (96%) | 5/5 (100%) | 5/5 (100%) | 21 (35%) | 0.22 / 0.35 | -0.9 (2) |
| 2026-12-02 (6 drafters) | 60 | 0.65 | 27/31 (87%) | 4/5 (80%) | 5/5 (100%) | 20 (33%) | -0.04 / 0.38 | +3.3 (1) |
| 2026-12-03 (4 drafters) | 40 | 0.84 | 17/19 (89%) | 5/5 (100%) | 5/5 (100%) | 11 (28%) | 0.21 / 0.35 | -0.1 (3) |
| 2026-12-04 (4 drafters) | 38 | 0.83 | 18/21 (86%) | 4/5 (80%) | 4/5 (80%) | 10 (26%) | 0.35 / 0.34 | -1.7 (3) |

## Biggest misses, 2026-12-04

| player | ADP | ours vs ADP | ETR vs ADP | usual min | min | tag |
|---|---|---|---|---|---|---|
| Dominick Barlow PHI | 18.2 | -6.5 | -1.7 | 18.2 | 25.0 |  |
| Zuby Ejiofor ATL (rookie) | 24.0 | +0.4 | -4.2 | 12.8 | 20.0 |  |
| Corey Kispert ATL | 24.0 | -1.0 | +3.6 | 12.8 | 19.0 |  |
| Harrison Barnes SA | 24.0 | -5.5 | -9.9 | 13.5 | 0.0 |  |
| Zaccharie Risacher DAL | 22.7 | -1.9 | +2.2 | 24.0 | 23.0 |  |
| Carter Bryant SA | 24.0 | -3.9 | +0.0 | 15.4 | 14.0 |  |
| Anfernee Simons PHI | 23.9 | +2.6 | -1.0 | 22.4 | 20.0 |  |
| Max Christie DAL | 24.0 | -4.7 | -1.2 | 13.9 | 17.0 |  |
| Aaron Wiggins ATL | 19.9 | +3.1 | -0.3 | 24.2 | 31.0 |  |
| Victor Wembanyama SA | 1.0 | +16.2 | +19.4 | 32.3 | 36.0 |  |

## Missed the same way on 3+ of the last 10 slates

- Paul Reed: ETR below ours by 10.2, 10.2, 6.5
- Kel'el Ware: ETR above ours by 4.9, 7.7, 8.3
- Quentin Grimes: ETR above ours by 7.9, 6.3, 5.5
- Mo Bamba: ETR above ours by 5.0, 8.4, 5.5
- Ajay Mitchell: ETR below ours by 6.0, 6.6, 5.3
- Brandon Miller: ETR below ours by 5.3, 3.2, 6.2
- Shai Gilgeous-Alexander: ETR below ours by 3.5, 5.3, 6.9, 3.6
- Victor Wembanyama: ETR above ours by 4.9, 5.3, 3.2
- Isaiah Hartenstein: ETR below ours by 3.8, 3.0, 6.4
- Rudy Gobert: ETR below ours by 3.2, 4.2, 5.5
