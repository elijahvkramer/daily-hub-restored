#!/usr/bin/env python3
"""Daily Hub backup: export the Firestore documents and a copy of the site's code+data.
usage: backup_export.py <repo_dir> <out_dir>
Writes <out_dir>/daily-hub-backup-<date>.zip holding firestore/<doc>.json (raw Firestore REST JSON)
and site/ (git archive of HEAD). Prints the zip path and a one-line summary."""
import datetime, io, json, os, subprocess, sys, zipfile
repo, out = sys.argv[1], sys.argv[2]
sys.path.insert(0, os.path.join(repo, "scripts"))
import todo_lib
day = datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=-6))).strftime("%Y-%m-%d")
dst = os.path.join(out, f"daily-hub-backup-{day}.zip")
site = subprocess.run(["git", "-C", repo, "archive", "--format=zip", "HEAD"], check=True, capture_output=True).stdout
head = subprocess.run(["git", "-C", repo, "rev-parse", "HEAD"], check=True, capture_output=True, text=True).stdout.strip()
docs = {}
with zipfile.ZipFile(dst, "w", zipfile.ZIP_DEFLATED) as z:
    import requests
    h = {"Authorization": "Bearer " + todo_lib._token()}
    base = "https://firestore.googleapis.com/v1/projects/daily-hub-todos/databases/(default)/documents/"
    for name in ("todos/main", "friends/main", "todos/hub", "todos/hubhist", "todos/hubkey"):
        r = requests.get(base + name, headers=h, timeout=30)
        if r.status_code == 404:
            continue
        r.raise_for_status(); d = r.json()
        docs[name] = {"bytes": len(json.dumps(d)), "fields": sorted(d.get("fields", {})), "updateTime": d.get("updateTime")}
        z.writestr(f"firestore/{name.replace('/', '-')}.json", json.dumps(d, indent=1))
    assert "todos/main" in docs and "friends/main" in docs, "could not read the main Firestore documents"
    with zipfile.ZipFile(io.BytesIO(site)) as s:
        for i in s.infolist():
            if not i.is_dir():
                z.writestr("site/" + i.filename, s.read(i))
    z.writestr("README.txt", f"Daily Hub backup {day}\nSite commit: {head} (elijahvkramer/daily-hub-restored)\n"
               "firestore/*.json = Firestore REST documents (todos/main, friends/main, and the hub docs when present) as read at backup time.\n"
               "site/ = the website folder (index.html, scripts, data). Encrypted data still needs the site passphrase.\n")
print(dst); print(json.dumps({"date": day, "commit": head[:7], "docs": docs, "zip_bytes": os.path.getsize(dst)}))
