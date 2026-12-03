# (f) on the board vs the replay's (f), 2026-12-02: the drift explained

Measured 2026-12-03. The button press is the board order saved at 22:43:48Z, the first save after ETR's upload at 22:43:42Z.
The replay's (f) is `nba_tier_history.build(base="etr")` on the daily CSV.

- **Same code.** The board's own `nbaBuildPmF` reproduces the replay's (f) exactly on the lock inputs: all 98 players,
  cut 40 and the ladder lines. That holds with the inputs fed directly, as in brrSelfTest, and with the page loaded on
  the mirror as it stood at 22:27Z (`nba_latest.json` snapshot 22:22:54Z, the same as `adp_pm`).
- **ADP, ETR and priced-player tags at the press equal the lock.** ETR had one upload (22:43:38 and 22:43:42), and no
  mirror snapshot that day reproduces the press. The press differs from the replay at 11 of the top 40.
- **Cause 1, T2 order: Q tags on unpriced players.** The device's board had the slate's whole pool added (301 pool
  players in its order). The pool file tags players Underdog had already taken off the board (no ADP) as Questionable:
  Hart (NY), Landale (ATL) and Porter Jr. (ORL), among others. On the board, a player with an ETR line enters the build,
  so his team counts as a Q team and his healthy teammates get `qmate` (ranked first inside ADP-within-2). The CSV
  keeps tags for priced players only (Hart's `injury_pm` is blank; Landale and Porter Jr. are not in it), so the replay
  never sees those Q teams. With those three tags restored, the replay gives the press's T2 exactly:
  Johnson, Towns, Flagg, Tatum, Wagner, Barnes.
- **Cause 2, T5 tail: the cut.** The board fills T5 to the operator's current cut when it reaches into T5
  (`nbaBuildLaddersNew` cutAt); it was 36 at the press. The replay always fills to 40. The press therefore ranked 36,
  and the operator raised the cut to 40 by hand. Ranks 37-40 (Sabonis, George, Herro, Harper) were the board's order
  below the cut, not the build. With cut 36, the board's code gives the press's tail.
- **Cause 3, two pairs: precision.** Brunson/Acuff and Reid/Anunoby tie in the CSV, which keeps ETR to 0.1. The board
  broke the ties on ETR's raw decimals.
- With all three accounted for, every one of the press's top 36 is reproduced.

**Closed 2026-12-03 (coordinator):** none of the fixes is applied to (f), which is PREVIOUS. The 12-16 review notes that
the board's (f) and the replay's (f) differ only through device inputs: Q tags on pool players, the cut at the press,
and ties at 0.1.
