# Our morning Proj vs ETR's final upload, against ADP

Written nightly by scripts/nba_etr_match.py (its docstring has the definitions). Value = projection minus the average of the 6 players nearest by morning ADP, for ours at Lock AM and for ETR's last upload before lock (its first carries a random multiplier); the top 60 by ADP graded (40 on a 4-drafter slate), in four groups: the elite (ETR's top 2-4, cut at the biggest drop), then next / middle / 6th round on by morning ADP: under 19, 19-31 and 32 on with 6 drafters; under 13, 13-20 and 21 on with 4. 29 slates, 2026-10-28 to 2026-12-08. Rookie gap: ETR's value minus ours for players with no last season (+: we're lower); the board averages their last 3 ETR nights from 2026-11-07.

## Season

| | players | corr | direction (ETR 2+ off ADP) | ETR's top 5 we had above | ETR's bottom 5 we had below | big misses (3+) | CLV ours / ETR | rookie gap (n) |
|---|---|---|---|---|---|---|---|---|
| elite | 81 | 0.87 | 56/59 (95%) | 36/37 (97%) | - | 26 (32%) | 0.00 / -0.00 | - (0) |
| next | 387 | 0.61 | 152/181 (84%) | 15/16 (94%) | 25/28 (89%) | 96 (25%) | 0.19 / 0.52 | +1.1 (26) |
| middle | 332 | 0.58 | 114/129 (88%) | 12/14 (86%) | 15/16 (94%) | 82 (25%) | 0.20 / 0.52 | +1.9 (26) |
| 6th round on | 813 | 0.77 | 400/468 (85%) | 70/78 (90%) | 99/101 (98%) | 244 (30%) | 0.07 / 0.26 | +0.7 (40) |
| **all** | 1613 | 0.75 | 722/837 (86%) | 133/145 (92%) | 139/145 (96%) | 448 (28%) | 0.11 / 0.30 | +1.2 (92) |

## Last 7 slates

| | players | corr | direction (ETR 2+ off ADP) | ETR's top 5 we had above | ETR's bottom 5 we had below | big misses (3+) | CLV ours / ETR | rookie gap (n) |
|---|---|---|---|---|---|---|---|---|
| elite | 23 | 0.89 | 13/15 (87%) | 7/8 (88%) | - | 9 (39%) | -0.08 / -0.02 | - (0) |
| next | 82 | 0.56 | 31/34 (91%) | 2/3 (67%) | 6/6 (100%) | 25 (30%) | 0.24 / 0.51 | +1.1 (5) |
| middle | 68 | 0.50 | 24/27 (89%) | 6/7 (86%) | 4/5 (80%) | 21 (31%) | 0.24 / 0.49 | -0.3 (4) |
| 6th round on | 183 | 0.65 | 91/110 (83%) | 15/17 (88%) | 22/24 (92%) | 69 (38%) | 0.01 / 0.26 | -0.1 (8) |
| **all** | 356 | 0.68 | 159/186 (85%) | 30/35 (86%) | 32/35 (91%) | 124 (35%) | 0.10 / 0.29 | +0.2 (17) |

## Rookies (no last season), before and after the last-3 average

| | n | ETR minus ours | big misses |
|---|---|---|---|
| before 2026-11-07 | 25 | +2.78 | 9 |
| from 2026-11-07 | 67 | +0.59 | 16 |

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
| 2026-12-07 (6 drafters) | 58 | 0.42 | 22/28 (79%) | 4/5 (80%) | 3/5 (60%) | 26 (45%) | 0.14 / 0.37 | +1.0 (4) |
| 2026-12-08 (4 drafters) | 40 | 0.84 | 20/22 (91%) | 4/5 (80%) | 5/5 (100%) | 12 (30%) | 0.08 / 0.22 | -2.3 (1) |

## Biggest misses, 2026-12-08

| player | ADP | ours vs ADP | ETR vs ADP | usual min | min | tag |
|---|---|---|---|---|---|---|
| Cam Spencer MEM | 9.5 | -9.0 | +0.3 | 27.2 | 37.0 |  |
| Cedric Coward MEM | 13.6 | +1.5 | +6.9 | 29.2 | 34.0 | Questionable / Questionable |
| Scotty Pippen Jr. MEM | 24.0 | +0.7 | +6.0 | 11.7 | 19.0 | Questionable / Questionable |
| RayJ Dennis ATL | 24.0 | +1.7 | -3.3 | 3.7 | 0.0 |  |
| Kris Murray MEM | 21.1 | -8.4 | -3.6 | 23.5 | 23.0 |  |
| Carter Bryant SA | 24.0 | -0.2 | +4.3 | 16.3 | 17.0 |  |
| Onyeka Okongwu ATL | 11.1 | +2.5 | -1.8 | 32.3 | 37.0 |  |
| Nickeil Alexander-Walker ATL | 8.8 | +2.7 | -1.2 | 31.9 | 36.0 |  |
| Victor Wembanyama SA | 1.0 | +21.3 | +24.9 | 32.7 | 35.0 |  |
| Jahmai Mashack MEM | 24.0 | -3.3 | -6.9 | 13.5 | 11.0 |  |

## Missed the same way on 3+ of the last 10 slates

- Kel'el Ware: ETR above ours by 4.9, 7.7, 8.3
- Ajay Mitchell: ETR below ours by 6.0, 6.6, 5.3
- Shai Gilgeous-Alexander: ETR below ours by 5.3, 6.9, 3.6
- Buddy Hield: ETR above ours by 6.3, 4.4, 3.2
- Davion Mitchell: ETR above ours by 5.3, 3.0, 4.7
- Victor Wembanyama: ETR above ours by 5.3, 3.2, 3.6
