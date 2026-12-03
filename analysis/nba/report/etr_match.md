# Our morning Proj vs ETR's final upload, against ADP

Written nightly by scripts/nba_etr_match.py (its docstring has the definitions). Value = projection minus the average of the 6 players nearest by morning ADP, for ours at Lock AM and for ETR's last upload before lock (its first carries a random multiplier); the top 60 by ADP graded (40 on a 4-drafter slate), in four groups: the elite (ETR's top 2-4, cut at the biggest drop), then next / middle / 6th round on by morning ADP: under 19, 19-31 and 32 on with 6 drafters; under 13, 13-20 and 21 on with 4. 25 slates, 2026-10-28 to 2026-12-02. Rookie gap: ETR's value minus ours for players with no last season (+: we're lower); the board averages their last 3 ETR nights from 2026-11-07.

## Season

| | players | corr | direction (ETR 2+ off ADP) | ETR's top 5 we had above | ETR's bottom 5 we had below | big misses (3+) | CLV ours / ETR | rookie gap (n) |
|---|---|---|---|---|---|---|---|---|
| elite | 69 | 0.82 | 49/51 (96%) | 31/32 (97%) | - | 21 (30%) | 0.03 / 0.00 | - (0) |
| next | 345 | 0.62 | 137/166 (83%) | 14/15 (93%) | 23/26 (88%) | 86 (25%) | 0.20 / 0.52 | +1.3 (24) |
| middle | 298 | 0.62 | 103/116 (89%) | 9/10 (90%) | 12/12 (100%) | 70 (23%) | 0.20 / 0.55 | +2.3 (23) |
| 6th round on | 725 | 0.77 | 356/414 (86%) | 62/68 (91%) | 87/87 (100%) | 212 (29%) | 0.08 / 0.26 | +0.8 (34) |
| **all** | 1437 | 0.76 | 645/747 (86%) | 116/125 (93%) | 122/125 (98%) | 389 (27%) | 0.11 / 0.31 | +1.4 (81) |

## Last 7 slates

| | players | corr | direction (ETR 2+ off ADP) | ETR's top 5 we had above | ETR's bottom 5 we had below | big misses (3+) | CLV ours / ETR | rookie gap (n) |
|---|---|---|---|---|---|---|---|---|
| elite | 20 | 0.85 | 14/15 (93%) | 8/9 (89%) | - | 8 (40%) | 0.01 / 0.00 | - (0) |
| next | 98 | 0.57 | 39/47 (83%) | 4/5 (80%) | 8/8 (100%) | 29 (30%) | 0.21 / 0.45 | +1.0 (8) |
| middle | 82 | 0.61 | 32/36 (89%) | 4/4 (100%) | 4/4 (100%) | 20 (24%) | 0.13 / 0.51 | +2.3 (4) |
| 6th round on | 220 | 0.69 | 112/131 (85%) | 16/17 (94%) | 23/23 (100%) | 83 (38%) | 0.04 / 0.30 | +0.0 (10) |
| **all** | 420 | 0.70 | 197/229 (86%) | 32/35 (91%) | 35/35 (100%) | 140 (33%) | 0.06 / 0.30 | +0.8 (22) |

## Rookies (no last season), before and after the last-3 average

| | n | ETR minus ours | big misses |
|---|---|---|---|
| before 2026-11-07 | 25 | +2.78 | 9 |
| from 2026-11-07 | 56 | +0.77 | 14 |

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

## Biggest misses, 2026-12-02

| player | ADP | ours vs ADP | ETR vs ADP | usual min | min | tag |
|---|---|---|---|---|---|---|
| Isaiah Joe DET | 35.9 | -13.1 | -3.8 | 22.2 | 36.0 |  |
| VJ Edgecombe PHI | 33.7 | -5.4 | +3.3 | 34.9 | 32.0 |  |
| Kel'el Ware MIL | 23.6 | -12.2 | -3.9 | 23.2 | 30.0 |  |
| Anthony Black ORL | 36.0 | +6.4 | -0.5 | 33.6 | 32.0 |  |
| Isaiah Hartenstein OKC | 35.8 | +6.1 | -0.2 | 28.6 | 26.0 |  |
| Brandon Miller CHA | 32.3 | -0.9 | -7.1 | 29.4 | 35.0 |  |
| Tyrese Maxey PHI | 12.8 | -1.5 | +4.2 | 34.1 | 33.0 |  |
| Ryan Rollins MIL | 35.6 | -8.8 | -3.3 | 26.9 | 33.0 |  |
| Victor Wembanyama SA | 1.0 | -1.0 | +4.4 | 31.3 | 35.0 |  |
| Rui Hachimura LA | 35.9 | -6.4 | -1.1 | 31.1 |  | Questionable |

## Missed the same way on 3+ of the last 10 slates

- Paul Reed: ETR below ours by 10.2, 10.2, 6.5
- Kel'el Ware: ETR above ours by 4.9, 7.7, 8.3
- Quentin Grimes: ETR above ours by 7.9, 6.3, 5.5
- Mo Bamba: ETR above ours by 5.0, 8.4, 5.5
- Ajay Mitchell: ETR below ours by 6.0, 6.6, 5.3
- Davion Mitchell: ETR above ours by 6.6, 3.2, 5.3
- Brandon Miller: ETR below ours by 5.3, 3.2, 6.2
- Shai Gilgeous-Alexander: ETR below ours by 3.5, 5.3, 6.9, 3.6
- Rudy Gobert: ETR below ours by 5.8, 3.2, 4.2, 5.5
- Isaiah Hartenstein: ETR below ours by 3.6, 3.8, 3.0, 6.4
