# Pre-registration: (f) × section 10 reaches, and an (f)-style morning board (2026-12-02, before any result)

Operator follow-ups, relayed by the coordinator. Analysis only. Code: `scripts/nba_review_f_am.py`, on the pod replay's
machinery (`nba_pod_replay`: the night's real pods, the estimated seats and snake order, Underdog's swap scoring, real
standings and payouts). Every replayed team is "me" drafting off a list at a real seat; the round-6 pick is the replay's
seeded draw.

## Shared

- **Reach:** at-pick ADP − pick number ≥ 6. At-pick ADP is the window's ADP: `adp_pm` / `adp_close` in the PM,
  `adp_am` in the AM. The pick number is the replay's snake slot.
- **The section 10 reach rule** (the operator's seat rules): no reach in rounds 1-4 from any seat, and none in any
  round from seats 1-3.
- **Seat groups:** 1-3 and 4-6 (6-drafter pods; 4-drafter pods left out of the seat splits).
- **Results:** top-1% and top-10% rates, with 80% ranges from resampling nights (the replay's method). Differences are
  paired: the same pods and seats.
- **Tags:**
  - **PROVEN:** the 90% range clears 0;
  - **DIRECTIONAL:** the 80% range clears 0, or the same sign on 60%+ of nights;
  - **NOISE:** otherwise.

## 1. (f) × reaches (PM nights)

1. **How often (f) reaches:** the share of (f)'s replayed teams breaking the reach rule, by seat group.
2. **Do those teams do worse?** Teams breaking the rule against (f)'s teams that don't, by seat group. Pooled rates per
   night, then mean ± SE over nights, k of n. Not paired: these are different seats.
3. **The guard, (f)+g:** (f)'s list, but at each of my picks the first player on the list that doesn't break the reach
   rule. If no such player is in the next 60, the list's top as usual. Compared with (f), paired on top 1% and top 10%.
4. **Verdict:**
   - "(f) is aligned" if (f) rarely breaks the rule (under 10% of teams), or if (f)+g − (f) is NOISE;
   - "(f) needs the guard" if (f)+g − (f) is PROVEN or DIRECTIONAL positive.

## 2. An (f)-style morning board (AM nights)

- **(A)** his AM locked list (PREVIOUS).
- **(B)** the AM Tiers button as it is now (the 11-18 rules, AM orders), rebuilt from the AM lock's inputs
  (`nba_tier_history.build`, base "v3").
- **(C)** the AM "(f)": the 11-13 button on OUR morning projection's ladder (`build`, base "etr", which reads the
  window's projection, `ours_am`). Tiers move one toward ADP's at 2+ apart; AM rules inside.
- **(D)** our morning projection straight, rounded to whole points, ADP within ties.

**Report:**

- top-1% and top-10% for each, with ranges;
- the paired (C)−(A), (C)−(B) and (A)−(B), plus (D)−(A) and (C)−(D);
- the reach check on each (the share of teams breaking the reach rule).

**The "save at 5am" answer:** the list that's best on top 1% without being worse than another on top 10% beyond noise.
If no difference clears noise, the simplest list that ties: (D), then (B), then (C), then (A).

Nothing above changes after the results; any other cut is labelled post-hoc.
