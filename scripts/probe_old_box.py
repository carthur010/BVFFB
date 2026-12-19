#!/usr/bin/env python3
"""Temporary probe, round 2: check pre-2018 starter scores add up week by week. Prints shapes and counts only."""
import json, os, urllib.request, urllib.error
LEAGUE_ID = 1068706
BASE = "https://lm-api-reads.fantasy.espn.com/apis/v3/games/ffl"

def get(url):
    h = {"Cookie": f"espn_s2={os.environ['ESPN_S2']}; SWID={os.environ['SWID']}", "User-Agent": "Mozilla/5.0", "Accept": "application/json"}
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers=h), timeout=90) as r:
            j = json.loads(r.read().decode())
        return j[0] if isinstance(j, list) and j else j
    except urllib.error.HTTPError as e:
        return {"_err": e.code}

shown = False
for y in range(2011, 2018):
    s = get(f"{BASE}/leagueHistory/{LEAGUE_ID}?seasonId={y}&view=mSettings")
    sch = (s.get("settings") or {}).get("scheduleSettings") or {}
    print(f"{y} settings: matchupPeriodCount={sch.get('matchupPeriodCount')} playoffTeams={sch.get('playoffTeamCount')} playoffMatchupPeriodLength={sch.get('playoffMatchupPeriodLength')} finalScoringPeriod={(s.get('status') or {}).get('finalScoringPeriod')}", flush=True)
    for sp in range(1, 18):
        j = get(f"{BASE}/leagueHistory/{LEAGUE_ID}?seasonId={y}&view=mBoxscore&view=mMatchupScore&scoringPeriodId={sp}")
        if "_err" in j:
            print(f"  sp{sp}: HTTP {j['_err']}"); continue
        mps, sides, ok_sp, ok_tot, miss, slots, nent, nent_other, tiers = set(), 0, 0, 0, 0, set(), 0, 0, set()
        for m in j.get("schedule", []):
            for side in (m.get("home"), m.get("away")):
                if not side: continue
                ents = (side.get("rosterForMatchupPeriod") or {}).get("entries", [])
                if not ents: continue
                if not shown:
                    e = ents[0]; print("  entry keys:", sorted(e.keys()), "ppe keys:", sorted((e.get("playerPoolEntry") or {}).keys()),
                                       "player keys:", sorted(((e.get("playerPoolEntry") or {}).get("player") or {}).keys())[:20]); shown = True
                mps.add(m.get("matchupPeriodId")); tiers.add(m.get("playoffTierType")); sides += 1
                st = 0.0
                for e in ents:
                    slots.add(e.get("lineupSlotId")); nent += 1
                    st += (e.get("playerPoolEntry") or {}).get("appliedStatTotal") or 0
                    pl = (e.get("playerPoolEntry") or {}).get("player") or {}
                    if any(x.get("scoringPeriodId") not in (None, 0, sp) for x in pl.get("stats", [])): nent_other += 1
                psp = (side.get("pointsByScoringPeriod") or {}).get(str(sp))
                if psp is not None and abs(st - psp) < 0.06: ok_sp += 1
                elif abs(st - (side.get("totalPoints") or 0)) < 0.06: ok_tot += 1
                else: miss += 1
        if sides:
            print(f"  sp{sp}: matchupPeriods={sorted(mps)} tiers={sorted(t for t in tiers if t)} sides={sides} entries={nent} slots={sorted(slots)} sumMatchesWeek={ok_sp} sumMatchesMatchupTotal={ok_tot} neither={miss} entriesWithOtherWeekStats={nent_other}", flush=True)
        else:
            print(f"  sp{sp}: no rosters", flush=True)
