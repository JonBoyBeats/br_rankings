# Our morning Proj vs ETR's final upload, against ADP

Written nightly by scripts/nba_etr_match.py (its docstring has the definitions). Value = projection minus the average of the 6 players nearest by morning ADP, for ours at Lock AM and for ETR's last upload before lock (its first carries a random multiplier); the top 60 by ADP graded (40 on a 4-drafter slate), in four groups: the elite (ETR's top 2-4, cut at the biggest drop), then next / middle / 6th round on by morning ADP: under 19, 19-31 and 32 on with 6 drafters; under 13, 13-20 and 21 on with 4. 23 slates, 2026-10-28 to 2026-11-30. Rookie gap: ETR's value minus ours for players with no last season (+: we're lower); the board averages their last 3 ETR nights from 2026-11-07.

## Season

| | players | corr | direction (ETR 2+ off ADP) | ETR's top 5 we had above | ETR's bottom 5 we had below | big misses (3+) | CLV ours / ETR | rookie gap (n) |
|---|---|---|---|---|---|---|---|---|
| elite | 62 | 0.83 | 46/47 (98%) | 29/29 (100%) | - | 19 (31%) | 0.00 / -0.06 | - (0) |
| next | 317 | 0.62 | 126/154 (82%) | 13/14 (93%) | 20/23 (87%) | 77 (24%) | 0.19 / 0.52 | +1.2 (22) |
| middle | 275 | 0.61 | 94/107 (88%) | 7/8 (88%) | 11/11 (100%) | 63 (23%) | 0.19 / 0.54 | +2.3 (23) |
| 6th round on | 663 | 0.78 | 327/382 (86%) | 58/64 (91%) | 81/81 (100%) | 189 (29%) | 0.10 / 0.27 | +0.9 (33) |
| **all** | 1317 | 0.76 | 593/690 (86%) | 107/115 (93%) | 112/115 (97%) | 348 (26%) | 0.11 / 0.31 | +1.4 (78) |

## Last 7 slates

| | players | corr | direction (ETR 2+ off ADP) | ETR's top 5 we had above | ETR's bottom 5 we had below | big misses (3+) | CLV ours / ETR | rookie gap (n) |
|---|---|---|---|---|---|---|---|---|
| elite | 17 | 0.88 | 15/15 (100%) | 9/9 (100%) | - | 7 (41%) | -0.11 / -0.24 | - (0) |
| next | 102 | 0.63 | 42/52 (81%) | 4/5 (80%) | 7/7 (100%) | 24 (24%) | 0.22 / 0.47 | +1.2 (9) |
| middle | 83 | 0.60 | 31/37 (84%) | 2/2 (100%) | 3/3 (100%) | 17 (20%) | 0.14 / 0.49 | +2.3 (4) |
| 6th round on | 218 | 0.74 | 113/135 (84%) | 18/19 (95%) | 25/25 (100%) | 76 (35%) | 0.09 / 0.29 | +0.2 (12) |
| **all** | 420 | 0.75 | 201/239 (84%) | 33/35 (94%) | 35/35 (100%) | 124 (30%) | 0.09 / 0.27 | +0.9 (25) |

## Rookies (no last season), before and after the last-3 average

| | n | ETR minus ours | big misses |
|---|---|---|---|
| before 2026-11-07 | 25 | +2.78 | 9 |
| from 2026-11-07 | 53 | +0.79 | 13 |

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

## Biggest misses, 2026-11-30

| player | ADP | ours vs ADP | ETR vs ADP | usual min | min | tag |
|---|---|---|---|---|---|---|
| Luke Kornet SA | 36.0 | -9.0 | +3.4 | 14.8 | 23.0 |  |
| Kel'el Ware MIL | 35.0 | -7.0 | +0.8 | 22.6 | 29.0 |  |
| Jared McCain OKC | 36.0 | +4.2 | -3.3 | 31.0 | 25.0 |  |
| Shai Gilgeous-Alexander OKC | 4.1 | +9.2 | +2.3 | 34.6 | 36.0 |  |
| Ajay Mitchell OKC | 34.8 | +10.5 | +3.8 | 29.3 | 35.0 |  |
| Stephon Castle SA | 13.0 | -0.7 | +5.3 | 32.0 | 36.0 |  |
| Aaron Gordon DEN | 36.0 | +6.1 | +0.4 | 29.2 | 0.0 |  |
| Devin Vassell SA | 36.0 | -3.8 | +1.8 | 30.0 | 36.0 |  |
| Kyle Kuzma MIL | 36.0 | -7.0 | -1.6 | 29.0 | 26.0 |  |
| Jaime Jaquez Jr. MIL | 35.8 | -0.3 | -5.4 | 27.8 | 0.0 | Questionable |

## Missed the same way on 3+ of the last 10 slates

- Paul Reed: ETR below ours by 8.4, 10.2, 10.2, 6.5
- Quentin Grimes: ETR above ours by 7.9, 6.3, 5.5
- Daniss Jenkins: ETR above ours by 6.6, 7.9, 4.5
- Mo Bamba: ETR above ours by 5.0, 8.4, 5.5
- Jeremiah Fears: ETR above ours by 4.6, 8.3, 3.9
- Shai Gilgeous-Alexander: ETR below ours by 3.5, 5.3, 6.9
- VJ Edgecombe: ETR above ours by 5.8, 4.3, 3.9
- Darius Garland: ETR below ours by 5.2, 5.5, 3.2
- Rudy Gobert: ETR below ours by 5.8, 3.2, 4.2
- Trae Young: ETR below ours by 4.1, 3.1, 5.0
- Amen Thompson: ETR below ours by 5.4, 3.0, 3.2
- Isaiah Hartenstein: ETR below ours by 3.6, 3.8, 3.0
