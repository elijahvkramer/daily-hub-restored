#!/usr/bin/env python3
"""Rebuild data/manifest.json from the files on disk. usage: rebuild_manifest.py [repo_dir]"""
import datetime, json, os, sys
repo = sys.argv[1] if len(sys.argv) > 1 else "."
path = os.path.join(repo, "data", "manifest.json")
man = json.load(open(path)) if os.path.exists(path) else {}
for kind in ("market", "news", "calendar"):
    d = os.path.join(repo, "data", kind)
    man[kind] = sorted((f[:-9] for f in os.listdir(d) if f.endswith(".json.enc")), reverse=True) if os.path.isdir(d) else []
man["updated"] = datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds")
with open(path, "w") as f:
    json.dump(man, f, indent=1)
print({k: len(man[k]) for k in ("market", "news", "calendar")})
