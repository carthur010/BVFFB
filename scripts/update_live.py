#!/usr/bin/env python3
"""Live scores for the current week, written to data/live.json while games are on.

For each matchup: current points and a projected final. The projected final is ESPN's own live
projection when the API gives one; otherwise it is the current score plus, for every starter, his
ESPN projection if his NFL game hasn't kicked off, or the unplayed share of it if the game is under way.
"""
import datetime, json, os, sys, time, urllib.request, urllib.error
from pathlib import Path

LEAGUE_ID = int(os.environ.get("LEAGUE_ID", "1068706"))
OUT = Path(__file__).resolve().parent.parent / "data" / "live.json"
BASE = "https://lm-api-reads.fantasy.espn.com/apis/v3/games/ffl"
BENCH = {20, 21}
GAME_MS = 3.25 * 3600 * 1000  # a typical NFL game, kickoff to final
POS = {1: "QB", 2: "RB", 3: "WR", 4: "TE", 5: "K", 16: "D/ST"}


def get(url):
    cookie = f"espn_s2={os.environ['ESPN_S2']}; SWID={os.environ['SWID']}"
    req = urllib.request.Request(url, headers={"Cookie": cookie, "User-Agent": "Mozilla/5.0", "Accept": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.loads(r.read().decode())
    except urllib.error.HTTPError as e:
        if e.code in (401, 403):
            sys.exit("ESPN refused the login cookies; update the ESPN_S2 and SWID secrets in GitHub.")
        raise


def main():
    today = datetime.date.today()
    year = int(os.environ.get("SEASON") or (today.year if today.month >= 8 else today.year - 1))
    lg = f"{BASE}/seasons/{year}/segments/0/leagues/{LEAGUE_ID}"
    st = get(f"{lg}?view=mSettings")
    wk = st.get("scoringPeriodId") or st["status"]["currentMatchupPeriod"]
    box = get(f"{lg}?view=mBoxscore&view=mMatchupScore&scoringPeriodId={wk}")
    pro = get(f"{BASE}/seasons/{year}?view=proTeamSchedules_wl")["settings"]["proTeams"]
    kick, abbr = {}, {p["id"]: p.get("abbrev") for p in pro}
    for p in pro:
        for g in (p.get("proGamesByScoringPeriod") or {}).get(str(wk), []):
            kick[p["id"]] = g.get("date")
    now = time.time() * 1000

    def stat(pl, src):
        return next((s.get("appliedTotal") or 0 for s in pl.get("stats", [])
                     if s.get("scoringPeriodId") == wk and s.get("statSourceId") == src and s.get("statSplitTypeId") == 1), None)

    games, started_any, left_any = [], False, False
    for m in box.get("schedule", []):
        if m.get("matchupPeriodId") != wk or not m.get("away"):
            continue
        sides = []
        for side in (m["home"], m["away"]):
            cur, rest, n_left, players = 0.0, 0.0, 0, []
            for e in (side.get("rosterForCurrentScoringPeriod") or {}).get("entries", []):
                if e["lineupSlotId"] in BENCH:
                    continue
                pl = e["playerPoolEntry"]["player"]
                act = e["playerPoolEntry"].get("appliedStatTotal") or stat(pl, 0) or 0.0
                proj = stat(pl, 1) or 0.0
                cur += act
                k = kick.get(pl.get("proTeamId"))
                # 0 = not started, 1 = playing now, 2 = done (or bye)
                st = 2 if k is None or now >= k + GAME_MS else (0 if now < k else 1)
                players.append({"s": e["lineupSlotId"], "n": pl.get("fullName", "?"), "pos": POS.get(pl.get("defaultPositionId"), "?"),
                                **({"pro": abbr[pl.get("proTeamId")]} if abbr.get(pl.get("proTeamId")) else {}),
                                "pts": round(act, 2), "proj": round(proj, 1), "st": st, **({"k": k} if st == 0 and k else {})})
                if k is None:          # bye or unknown: nothing left to play
                    continue
                if now < k:
                    rest += proj
                    n_left += 1
                elif now < k + GAME_MS:
                    frac = max(0.0, 1 - (now - k) / GAME_MS)
                    rest += max(0.0, proj - act) * frac if act < proj else proj * frac * 0.5
                    n_left += 1
            total = side.get("totalPointsLive")
            if total is None:
                total = side.get("totalPoints") if m.get("winner") != "UNDECIDED" else cur
            espn_live = side.get("totalProjectedPointsLive")
            final_proj = espn_live if espn_live is not None else total + rest
            started_any = started_any or total > 0
            left_any = left_any or n_left > 0
            sides.append({"id": side["teamId"], "pts": round(total or 0, 2), "proj": round(final_proj or 0, 2),
                          "left": n_left, "rest": round(rest, 2), "pl": players})
        games.append({"h": sides[0], "a": sides[1], "final": m.get("winner") not in (None, "UNDECIDED")})

    data = {"y": year, "wk": wk, "U": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "on": bool(started_any and left_any), "games": games}
    # between games nothing moves: keep the old time stamp so a timer run with no news makes no commit
    try:
        prev = json.loads(OUT.read_text())
        if not data["on"] and prev.get("U") and {k: v for k, v in prev.items() if k != "U"} == {k: v for k, v in data.items() if k != "U"}:
            data["U"] = prev["U"]
    except Exception:
        pass
    OUT.write_text(json.dumps(data, separators=(",", ":")))
    print(f"Live week {wk}: {len(games)} games, in progress: {data['on']}")


if __name__ == "__main__":
    for k in ("ESPN_S2", "SWID"):
        if not os.environ.get(k):
            sys.exit(f"Missing {k}.")
    main()
