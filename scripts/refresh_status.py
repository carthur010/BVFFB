#!/usr/bin/env python3
"""Write data/status.json, which the site's stale-data banner reads.

  ok    the last refresh that pulled from ESPN and passed the safety check (UTC)
  fail  the last refresh that failed, if it came after the last good one
  why   a short plain reason for that failure

Usage:  python3 scripts/refresh_status.py ok
        python3 scripts/refresh_status.py fail "reason"
"""
import datetime, json, sys
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "data" / "status.json"


def main():
    now = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    try:
        st = json.loads(OUT.read_text())
    except Exception:
        st = {}
    if len(sys.argv) > 1 and sys.argv[1] == "ok":
        st = {"ok": now}
    elif len(sys.argv) > 1 and sys.argv[1] == "fail":
        st = {"ok": st.get("ok"), "fail": now, "why": (sys.argv[2] if len(sys.argv) > 2 else "")[:160]}
    else:
        sys.exit("Usage: refresh_status.py ok | fail \"reason\"")
    OUT.write_text(json.dumps(st, separators=(",", ":")))
    print(f"status: {st}")


if __name__ == "__main__":
    main()
