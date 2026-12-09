# dk_page seed-dependent check failures (test-fixture item, logged 2026-12-09)

Two checks in tests/dk_page.js fail on some seeds of DK_PAGE_SEED, on main before the equal mix (cb5ab80) and after it (3aa5e1e) alike.
Every failing seed's FAIL line, detail JSON included, is byte-identical across the two commits, so neither failure comes from the equal mix.
Fix tomorrow in the fixture or the checks. Nothing changed tonight.

Each seed, run on both commits (the summary lines are copied from the run output):

| seed | 3aa5e1e | cb5ab80 | failing check |
|---|---|---|---|
| 29 | 428 passed, 1 failed | 424 passed, 1 failed | mains best first, pinned DK_PAGE_SEED=29: a C4 relax sl  |
| 12345 | 427 passed, 1 failed | 423 passed, 1 failed | PUJ split: caps respected (Max contests per lineup, the  |
| 231746716 | 427 passed, 1 failed | 423 passed, 1 failed | main contests: And-One and Quarter Jukebox each best fi  |
| 453511576 | 428 passed, 0 failed | 424 passed, 0 failed | none |
| 546859379 | 428 passed, 0 failed | 424 passed, 0 failed | none |

- "PUJ split: caps respected": with seed 12345 the Max exposure check fails (expo false), and the And-One half fills 5 of 6 (Max exposure stopped 7).
- "main contests: And-One and Quarter Jukebox each best first": fails with seed 231746716.
- "mains best first, pinned DK_PAGE_SEED=29": the pinned check, already known (flaky_mains_best_first_2026-12-04.out).

The fixture's small night lets the caps bind on some seeds. Candidates: pin the default seed, or make these checks accept a short fill where the page names the cap that stops it.
