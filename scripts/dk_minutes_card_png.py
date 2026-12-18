"""Draw one slate (or one game) of the Minutes card as a 390 px PNG at device scale 2, for a review chat to post as an image
(Jon via the hub, 2026-12-17: the card is read in the chat, not on the Results tab). Reads analysis/cbb/dk/minutes_card.json
(scripts/dk_minutes_card.py); draws exactly what is there: team blocks in tip order, the header (|miss| ours / GJ, rotation
projected -> actual, starters / bench net shift by the box's starters), players by actual minutes (S: started; J: Jon's page Mark out), Player / Sal / Ours / GJ / Act / d ours / d GJ / DK,
deltas of +5 or more green and -5 or less red, "+N hidden" per team. Ours is the final minutes at lock (after the pipeline's
Outs and Jon's marks); where that differs from the pipeline's minutes a grey "pre" line under it shows the pipeline's, and a
team refit only approximately (no lock-time file) carries "≈" on its header. No automatic tags. Uses Node's Playwright (the browser on this machine).

  python3 scripts/dk_minutes_card_png.py --slate 2026-12-14_158001 [--game ASU@ORST | --by-game] --out DIR
writes DIR/minutes_card_<slate>[_<game>].png and prints the paths.
"""
import argparse, html, json, os, subprocess, tempfile

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
DATA = os.path.join(ROOT, "analysis", "cbb", "dk", "minutes_card.json")
HOT = 5.0
CSS = """
* { box-sizing: border-box; } html, body { margin: 0; background: #080b11; color: #fff; }
body { font-family: system-ui, -apple-system, "Segoe UI", sans-serif; font-size: 14px; width: 390px; padding: 12px; }
h1 { font-size: 16px; margin: 0 0 2px; } .sub { font-size: 12px; color: #8b94a4; }
.blk { margin-top: 14px; } .hd { border-bottom: 1px solid #2a3140; padding-bottom: 4px; } .tm { font-size: 14px; }
table { width: 100%; table-layout: fixed; border-collapse: collapse; margin-top: 2px; }
col.p { width: auto; } col.s { width: 36px; } col.n { width: 34px; } col.o { width: 44px; } col.d { width: 40px; } col.t { width: 30px; }
th, td { padding: 3px 2px; font-size: 12px; border-bottom: 1px solid #1c212c; }
th { color: #8b94a4; font-weight: 600; font-size: 11px; }
.pl { text-align: left; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.n { text-align: right; font-family: ui-monospace, Menlo, monospace; white-space: nowrap; padding-left: 5px; }
.a { font-weight: 700; } .up { color: #46b36b; font-weight: 700; } .dn { color: #e66767; font-weight: 700; }
.ln { color: #c3c2b7; } .st { display: inline-block; font-size: 9px; font-weight: 700; color: #080b11; background: #8b94a4; border-radius: 3px; padding: 0 3px; margin-right: 4px; vertical-align: 1px; } .jm { background: #e0a43a; } .pre { display: block; font-size: 8.5px; white-space: nowrap; color: #8b94a4; line-height: 1.1; } .q { color: #e0a43a; } .o { color: #e66767; } .hid { font-size: 11.5px; color: #8b94a4; margin-top: 3px; }
"""
SHOT = """
const { chromium } = require("playwright");
(async () => {
  const [src, out] = process.argv.slice(2);
  const b = await chromium.launch();
  const pg = await b.newPage({ viewport: { width: 390, height: 100 }, deviceScaleFactor: 2 });
  await pg.goto("file://" + src);
  await pg.screenshot({ path: out, fullPage: true });
  await b.close();
})();
"""


def num(v):
    if v is None:
        return "–"
    return ("%.0f" if abs(v) >= 100 or float(v).is_integer() else "%.1f") % v


def delta(v):
    if v is None:
        return '<td class="n">–</td>'
    cls = " up" if v >= HOT else " dn" if v <= -HOT else ""
    return '<td class="n%s">%s%s</td>' % (cls, "+" if v > 0 else "−" if v < 0 else "", num(abs(v)))


def sgn(v):
    return ("+" if v > 0 else "−" if v < 0 else "±") + num(abs(v))


def line_text(l):
    """Line -6.5 · O/U 141.5 · implied 74.0 -> final 81-70 (+11) · d total +9.5 · d team +7.0 · covered by 4.5"""
    if not l or l.get("spread") is None:
        return "Line not on file"
    s = "Line %s · O/U %s · implied %.1f" % ("PK" if l["spread"] == 0 else sgn(l["spread"]), "%g" % l["ou"], l["implied"])
    if l.get("score") is None:
        return s + " → final not on file"
    c = l["cover"]
    cv = "covered by %s" % num(c) if c > 0 else "missed the cover by %s" % num(-c) if c < 0 else "push"
    return s + " → final %s–%s (%s) · Δtotal %s · Δteam %s · %s" % (num(l["score"]), num(l["opp_score"]), sgn(l["margin"]),
                                                                    sgn(l["d_total"]), sgn(l["d_team"]), cv)


def team(t):
    opp = [x for x in t["game"].split("@") if x != t["team"]]
    at = "@ " if t["game"].startswith(t["team"] + "@") else "vs "
    rows = "".join(
        '<tr><td class="pl">%s</td><td class="n">%.1f</td><td class="n">%s</td><td class="n">%s</td><td class="n a">%s</td>%s%s<td class="n %s">%s</td></tr>' % (
            ('<span class="st">S</span>' if p.get("st") else "") + ('<span class="st jm">J</span>' if p.get("out_by") == "jon" else "")
            + html.escape(p["name"]), p["sal"] / 1000.0, num(p["ours"]) + ('<span class="pre">pre %s</span>' % num(p["pre"]) if p.get("pre") is not None else ""), num(p["gj"]), num(p["act"]), delta(p["d_ours"]), delta(p["d_gj"]),
            {"Q": "q", "Out": "o"}.get(p["tag"], ""), p["tag"]) for p in t["players"])
    hid = '<div class="hid">+%d hidden (didn\'t matter before or after)</div>' % t["hidden"] if t["hidden"] else ""
    return ('<div class="blk"><div class="hd"><div class="tm"><b>%s</b>%s <span class="sub">%s%s%s</span></div>'
            '<div class="sub ln">%s</div>'
            '<div class="sub">|miss| ours %s · GJ %s · rotation %d → %d%s</div></div>'
            '<table><colgroup><col class="p"><col class="s"><col class="o"><col class="n"><col class="n"><col class="d"><col class="d"><col class="t"></colgroup>'
            '<thead><tr><th class="pl">Player</th><th class="n">Sal</th><th class="n">Ours</th><th class="n">GJ</th><th class="n">Act</th>'
            '<th class="n">Δus</th><th class="n">ΔGJ</th><th class="n">DK</th></tr></thead><tbody>%s</tbody></table>%s</div>') % (
        t["team"], ' <span class="sub" title="refit approximately: no lock-time minutes file">≈</span>' if t.get("approx") else "", at, opp[0] if opp else "", (" · " + t["tip"]) if t["tip"] else "", html.escape(line_text(t.get("line"))), num(t["sum_ours"]), num(t["sum_gj"]),
        t["rot_ours"], t["rot_act"], "" if t.get("st_shift") is None else " · starters %s / bench %s" % (sgn(t["st_shift"]), sgn(t["bench_shift"])),
        rows, hid)


def page(s, teams, title):
    return ('<!doctype html><meta charset="utf-8"><style>%s</style><h1>Minutes card · %s</h1>'
            '<div class="sub">%s · %d shown · %d hidden · Δ = actual − projected, ±5 coloured</div>%s') % (
        CSS, html.escape(title), s["draft_group"], sum(len(t["players"]) for t in teams), sum(t["hidden"] for t in teams),
        "".join(team(t) for t in teams))


def main():
    a = argparse.ArgumentParser()
    a.add_argument("--slate", required=True)
    a.add_argument("--game")
    a.add_argument("--by-game", action="store_true")
    a.add_argument("--out", required=True)
    a = a.parse_args()
    s = next((x for x in json.load(open(DATA))["slates"] if x["slate"] == a.slate), None)
    if not s:
        raise SystemExit("no slate %s in %s" % (a.slate, DATA))
    games = list(dict.fromkeys(t["game"] for t in s["teams"]))
    parts = [(g, [t for t in s["teams"] if t["game"] == g]) for g in ([a.game] if a.game else games)] if (a.game or a.by_game) \
        else [(None, s["teams"])]
    os.makedirs(a.out, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        js = os.path.join(tmp, "shot.js")
        open(js, "w").write(SHOT)
        for g, teams in parts:
            if not teams:
                raise SystemExit("no game %s on %s" % (g, a.slate))
            src = os.path.join(tmp, "card.html")
            open(src, "w", encoding="utf-8").write(page(s, teams, s["date"][5:] + (" · " + g if g else "")))
            out = os.path.abspath(os.path.join(a.out, "minutes_card_%s%s.png" % (a.slate, "_" + g.replace("@", "-") if g else "")))
            subprocess.run(["node", js, src, out], check=True)
            print(out)


if __name__ == "__main__":
    main()
