# NBA DK Classic mode in dk.html: pre-registration (2026-12-03, before any build or any night is played)

Purpose: play NBA DraftKings Classic main contests nightly at about $20-30, with ETR's projections and ownership held
fixed as inputs. The reps then test the shared field sim, bank, cut and fill with the input variables still. The
results feed the CBB cut/fill work. Coordinator brief 2026-12-03, operator's design.

## What the NBA mode reads
- **ETR's DK file**, `DK_NBA_DFS_Projections.csv`, by upload or paste (as Gajewski's file is loaded):
  - Player, Pos, Team, Opp, Salary ("$11,100"), FPTS, Ceiling, ProjOwn ("23.0%"), Slate, Scenario, DKSlateID, DKName.
  - Only rows with Scenario "Default" and Slate "MAIN" are used.
  - **Proj** = FPTS; **Own** = ProjOwn; Ceiling is kept per player.
  - A player at 0.0 FPTS is Out.
  - DKSlateID is the DK draftable id that joins DK's salary/entries file.
- **DK's own slate file** (salaries/entries), as in CBB, for ids, game start times and the entries export.
- **Fallback, projections only:** `NBA_Full_Day_Projections.csv` (DK Proj, DK Ceiling). It has no ownership, salary or
  position, so the NBA mode never runs on it alone. Without file 1 the page says so and stops.

## What the NBA mode switches off
- Our projection, minutes, the source split (Gajewski, RotoWire), the VA/our ownership layers and the deep-bench
  filter. ETR's file is Proj and Own, straight.
- Nothing is shared with CBB's inputs or saved state: NBA storage keys and sync files are separate per sport.

## What stays the one shared code path
The field sim, the Autopilot v2 bank, the cut, the variants, the fill, auto-save and the Results grading. ETR's Own
goes into the field sim, with the P and D settings applied on it. Every later improvement lands in both sports.
**CBB behaviour does not change:** the CBB mode must produce the same output as before on a seeded run.

## Roster
- Eight slots: PG, SG, SF, PF, C, G (PG/SG), F (SF/PF), UTIL. Salary cap $50,000.
- Eligibility comes from DK's roster position (e.g. "PG/SG").
- The solver keeps a legal lineup with Hall-condition constraints over the slots. Slot assignment and late swap use a
  matching over all eight slots, not CBB's G/F counts.

## Contests
- Until the operator names which NBA contests are the main and the flagship, they are profiled by size, as in CBB
  (800+ entries is a main).

## Grading (nightly, from DK's standings exports)
1. **Our entries against the field, per contest:** the same scorecard as CBB (finish percentile, cash rate, ROI, best
   finish).
2. **ETR's ownership against the realised ownership** (%Drafted in the standings), every night for 14 nights. It is
   assumed to be the gold standard, so it is checked. Measures, per night and pooled:
   - mean absolute error in points of ownership;
   - bias by projected band (0-5, 5-10, 10-20, 20-30, 30+%);
   - rank correlation;
   - the chalk miss: players projected 25%+ against what they drew.
   - The bar for calling ETR's ownership biased: a band's mean error of the same sign on 10 of 14 nights, with a
     slate-clustered 80% range wholly on that side. Short of that it is noted as directional, not acted on.
3. **The NBA sim's noise, fitted (not CBB's 0.20 / 0.5):** the v2 bake-off method. For each night, where the real
   top 100 sit against the projected optimum, set beside the bank's draw at candidate noise levels; pick the level
   whose top-100 distance distribution matches best.
   - The player-level spread is tested the same way: the default (0.35 x Proj) against ETR's per-player Ceiling
     (median 33% over FPTS, range 15-67%), scaled to the same quantile.
   - The NBA mode runs CBB's values, labelled provisional, until the fit has 5 nights. The first fit is then frozen
     and refitted at 14 nights.
   - Nothing changes mid-test, and no pass bar changes after results are in.

## Amendments (2026-12-03, before any night is played; coordinator, from the operator)
- **ETR rows:** Scenario "Default" only. Slate "MAIN" holds through the DKSlateID join (a draft group's ids are its own),
  not a row filter.
- **Contests:** And-One, Quarter Jukebox and Dime Time are main by name. No NBA flagship yet: everything else by size,
  under 100 entries (or a ticket/qualifier) a qualifier, the rest main; all on the main field.
- **Autopilot v2, an NBA difference:** no minutes in NBA, so no minutes shocks; their share goes to the base (3 or fewer
  games 4,000 base + 1,000 busts; 4+ games 9,000 + 1,000), the totals as CBB's.
- **Field check (standing):** the field's player ownership against ETR's Own, mean absolute gap and the largest gaps, on
  the page at every build and in the grader. The field is meant to reproduce ETR's Own; a gap is a field-sim defect to
  fix in D, not noise. First real file (157741, 2026-12-03): 0.9 points a player, largest 3.3 (Adebayo 26.1% to 29.4%).
- **DK's salary file:** the lobby pull fails loudly on a header it doesn't recognise (NBA; Status and Starting accepted).
