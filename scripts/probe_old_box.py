#!/usr/bin/env python3
"""Temporary probe: what player-level weekly data ESPN still serves for the oldest seasons. Prints shapes only."""
import json, os, urllib.request, urllib.error
LEAGUE_ID = 1068706
BASE = "https://lm-api-reads.fantasy.espn.com/apis/v3/games/ffl"

def get(url, filt=None):
    h = {"Cookie": f"espn_s2={os.environ['ESPN_S2']}; SWID={os.environ['SWID']}", "User-Agent": "Mozilla/5.0", "Accept": "application/json"}
    if filt: h["x-fantasy-filter"] = json.dumps(filt)
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers=h), timeout=90) as r:
            j = json.loads(r.read().decode())
        return j[0] if isinstance(j, list) and j else j
    except urllib.error.HTTPError as e:
        return {"_err": e.code}

def shape(j, wk):
    if "_err" in j: return f"HTTP {j['_err']}"
    sch = j.get("schedule", [])
    n_side = n_ent = n_pts = 0; periods = set(); keys = set()
    for m in sch:
        for s in (m.get("home"), m.get("away")):
            if not s: continue
            n_side += 1
            for k in ("rosterForCurrentScoringPeriod", "rosterForMatchupPeriod", "pointsByScoringPeriod"):
                if s.get(k): keys.add(k)
            ents = (s.get("rosterForCurrentScoringPeriod") or s.get("rosterForMatchupPeriod") or {}).get("entries", [])
            if ents: periods.add(m.get("matchupPeriodId"))
            n_ent += len(ents)
            n_pts += sum(1 for e in ents if (e.get("playerPoolEntry") or {}).get("appliedStatTotal") not in (None, 0))
    return f"seasonId={j.get('seasonId')} scoringPeriod={j.get('scoringPeriodId')} games={len(sch)} sides={n_side} rosterKeys={sorted(keys)} entries={n_ent} withPts={n_pts} periodsWithRosters={sorted(periods)[:6]}"

for y in list(range(2011, 2019)):
    for wk in (1, 14):
        for label, url in (("seasons", f"{BASE}/seasons/{y}/segments/0/leagues/{LEAGUE_ID}?view=mBoxscore&view=mMatchupScore&scoringPeriodId={wk}"),
                           ("history", f"{BASE}/leagueHistory/{LEAGUE_ID}?seasonId={y}&view=mBoxscore&view=mMatchupScore&scoringPeriodId={wk}"),
                           ("hist-mp", f"{BASE}/leagueHistory/{LEAGUE_ID}?seasonId={y}&view=mBoxscore&view=mMatchupScore&scoringPeriodId={wk}&matchupPeriodId={wk}")):
            print(f"{y} wk{wk} {label}: {shape(get(url), wk)}", flush=True)
    # end of season rosters
    j = get(f"{BASE}/leagueHistory/{LEAGUE_ID}?seasonId={y}&view=mRoster")
    if "_err" in j: print(f"{y} mRoster: HTTP {j['_err']}")
    else:
        ents = [e for t in j.get("teams", []) for e in (t.get("roster") or {}).get("entries", [])]
        print(f"{y} mRoster: teams={len(j.get('teams', []))} entries={len(ents)} slots={sorted({e.get('lineupSlotId') for e in ents})[:8]}")
    # weekly player stats from the player pool
    k = get(f"{BASE}/seasons/{y}/segments/0/leagues/{LEAGUE_ID}?view=kona_player_info",
            {"players": {"limit": 5, "sortPercOwned": {"sortPriority": 1, "sortAsc": False}, "filterStatsForSourceIds": {"value": [0]}, "filterStatsForSplitTypeIds": {"value": [1]}}})
    if "_err" in k:
        k = get(f"{BASE}/leagueHistory/{LEAGUE_ID}?seasonId={y}&view=kona_player_info",
                {"players": {"limit": 5, "filterStatsForSourceIds": {"value": [0]}, "filterStatsForSplitTypeIds": {"value": [1]}}})
    if "_err" in k: print(f"{y} kona weekly: HTTP {k['_err']}")
    else:
        pl = k.get("players", [])
        wks = sorted({s.get("scoringPeriodId") for p in pl for s in (p.get("player") or {}).get("stats", []) if s.get("statSplitTypeId") == 1 and s.get("seasonId") == y})
        print(f"{y} kona weekly: players={len(pl)} weeksWithStats={wks}")
    # transactions
    t = get(f"{BASE}/leagueHistory/{LEAGUE_ID}?seasonId={y}&view=mTransactions2&scoringPeriodId=3")
    print(f"{y} transactions: {'HTTP %s' % t['_err'] if '_err' in t else len(t.get('transactions', []))}")
