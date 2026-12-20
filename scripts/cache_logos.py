"""Copy every team logo into this repo so the site stops depending on random image hosts.

Reads every logo URL in data/league.json, downloads each one into logos/, and writes
data/logos.json, which maps the original URL to the saved file. The site uses the saved
copy when it has one and falls back to the original link (then initials) when it doesn't.

Safe to run again: logos already saved are skipped, and a failed download never removes
a copy saved earlier.

Usage: python3 scripts/cache_logos.py
"""
import hashlib
import json
import os
import re
import sys
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LEAGUE = os.path.join(ROOT, "data", "league.json")
MAP_FILE = os.path.join(ROOT, "data", "logos.json")
LOGO_DIR = os.path.join(ROOT, "logos")
MAX_BYTES = 2_000_000
TYPES = {"image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp", "image/svg+xml": "svg"}


def logo_urls():
    text = open(LEAGUE, encoding="utf8").read()
    return sorted(set(re.findall(r'"(https?://[^"\s]+)"', text)))


def sniff(data, header_type):
    kind = (header_type or "").split(";")[0].strip().lower()
    if kind in TYPES:
        return TYPES[kind]
    if data.startswith(b"\x89PNG"):
        return "png"
    if data.startswith(b"\xff\xd8"):
        return "jpg"
    if data[:6] in (b"GIF87a", b"GIF89a"):
        return "gif"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "webp"
    if b"<svg" in data[:500].lower():
        return "svg"
    return None


def fetch(url):
    req = urllib.request.Request(url.replace("http://", "https://", 1) if url.startswith("http://") else url,
                                 headers={"User-Agent": "Mozilla/5.0 (BVFFB logo cache)"})
    with urllib.request.urlopen(req, timeout=20) as r:
        data = r.read(MAX_BYTES + 1)
        if len(data) > MAX_BYTES:
            raise ValueError("over 2 MB")
        ext = sniff(data, r.headers.get("Content-Type"))
        if not ext:
            raise ValueError("not an image (%s)" % r.headers.get("Content-Type"))
        return data, ext


def main():
    os.makedirs(LOGO_DIR, exist_ok=True)
    old = {}
    if os.path.exists(MAP_FILE):
        old = json.load(open(MAP_FILE, encoding="utf8")).get("map", {})
    saved, failed = {}, {}
    for url in logo_urls():
        if url in old and os.path.exists(os.path.join(ROOT, old[url])):
            saved[url] = old[url]
            continue
        try:
            data, ext = fetch(url)
        except Exception as e:  # dead links are expected; keep going
            failed[url] = str(e)[:120]
            if url in old:
                saved[url] = old[url]
            continue
        name = "logos/%s.%s" % (hashlib.sha1(url.encode()).hexdigest()[:12], ext)
        with open(os.path.join(ROOT, name), "wb") as f:
            f.write(data)
        saved[url] = name
    out = {"map": dict(sorted(saved.items())), "failed": dict(sorted(failed.items()))}
    with open(MAP_FILE, "w", encoding="utf8") as f:
        json.dump(out, f, indent=1)
        f.write("\n")
    print("Saved %d logos, %d could not be downloaded." % (len(saved), len(failed)))
    for url, why in failed.items():
        print("  dead:", url, "·", why)
    return 0


if __name__ == "__main__":
    sys.exit(main())
