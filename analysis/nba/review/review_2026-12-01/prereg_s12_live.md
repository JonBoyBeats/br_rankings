# Pre-registration: the two section-12 live-sim changes (2026-12-02)

Approved by the operator 2026-12-02 (coordinator's chat). Written before any forward night is read.

## 1. Pre-tip without ETR: shown halved (ADOPTED-monitoring)

- **Change:** on the Live page (NBA-UD), before any game in the slate has started and with no ETR file loaded on the
  board today, the sim's top-1% chances are shown × 0.5 with an "Uncalibrated: load ETR" flag. With ETR loaded, or
  once a game tips, unchanged. The sim itself, top-10, wins and P/L are untouched.
- **PREVIOUS:** 31 nights, morning usual, K 3 at tip: lineups predicted 2%+ finished top 1% at 0.51 × the predicted rate
  (low on 26 of 31 nights).
- **Monitor:** from 2026-12-02, the same ratio against the halved chance (actual / (0.5 × predicted)), pooled over
  lineups predicted 2%+ raw, from `live_calibration.json` (`morning|3|0`). Logged in the tracker; no stop rule beyond
  flagging when it leaves 0.7-1.3 on 300+ lineups (section 12's own over/under-confidence bar).

## 2. K 1.6 at the half with ETR loaded (SHADOW, forward test)

- **Not live.** The page keeps K 2.0 at the half. The nightly `scripts/nba_live_calibration.py` already replays every
  night at the half with ETR's median as the usual at K 1.6 and K 2.0, and logs each night's log-loss sums in
  `analysis/nba/contests/live_calibration.json` (`etr|1.6|0.5`, `etr|2|0.5`). That is the shadow log.
- **Measure (section 12's, pre-registered in prereg_s11_s12.md):** per-night log loss per lineup, K 2.0 minus K 1.6
  (positive = K 1.6 better); mean ± SE over nights, and k of n nights positive.
- **Window:** forward nights only, slates dated 2026-12-02 on; decision at 14 such nights.
- **Rule:** ADOPT K 1.6 at the half (ETR loaded) if the mean beats 0 with its range clear of 0, the range being
  mean ± 2 SE (section 12's PROVEN bar). Otherwise keep K 2.0 and close the shadow. Either way it goes to the
  operator; nothing changes on the page without their yes.
- **PREVIOUS:** 31 nights, +0.0003 ± 0.0003, K 1.6 better on 19 of 31 (DIRECTIONAL).
