"""Copy the hub data files that cloud jobs and the Mac publish to Firestore (todos/hub, todos/hubhist) into the
Claude artifact's database, where the Daily Hub artifact reads them. See docs/ARTIFACT.md.

A Claude session runs it:
  1. db_list(slug, "todos/hub/f", as_file=true) -> A ; db_list(slug, "todos/hubhist/f", as_file=true) -> B
  2. python3 scripts/hub_bridge.py A B <outdir>
  3. db_write_files(slug, files from <outdir>/writes.json "files"); db_write(slug, ops from "deletes") if any
Only files that changed are written. The envelopes stay sealed: nothing is decrypted here.
"""
import json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import adb, hub_lib

MANIFEST = "data_manifest_json"
PHOTO_NEWS_DAYS = 3          # news editions with embedded photos are ~1 MB each: keep only a few


def join_manifests(old, new):
    """Union the date lists. The news job writes only the artifact and the brief/inbox jobs only Firestore, so
    taking either copy whole drops the other's dates (that hid every news edition Dec 23-28, 2026)."""
    a, b = json.loads(old["env"]), json.loads(new["env"])
    m = dict(a)
    for k, v in b.items():
        m[k] = sorted(set(a.get(k) or []) | set(v), reverse=True)[:60] if isinstance(v, list) else v
    m["updated"] = max(str(a.get("updated") or ""), str(b.get("updated") or ""))
    return {"at": max(old.get("at") or "", new.get("at") or ""), "env": json.dumps(m, separators=(",", ":"))}


def main(a):
    if len(a) < 3:
        print(__doc__); return 1
    list_hub, list_hist, outdir = a[0], a[1], a[2]
    files, deletes = [], []
    for doc, lf in (("hub", list_hub), ("hubhist", list_hist)):
        fs = hub_lib._read(doc)                   # {key: {at, env}} from Firestore
        before, vers = adb.load_list(lf)
        cur = adb.from_docs(before).get("files") or {}
        merged = dict(cur)
        for k, v in fs.items():                   # newer copy wins; keys only in the artifact stay
            if k == MANIFEST and k in cur:        # except the manifest, which is joined
                merged[k] = join_manifests(cur[k], v)
            elif k not in cur or (v.get("at") or "") >= ((cur.get(k) or {}).get("at") or ""):
                merged[k] = v
        import datetime
        cut = (datetime.date.today() - datetime.timedelta(days=hub_lib.KEEP_DAYS)).isoformat()
        gone = []
        for k in list(merged):                    # same pruning as hub_lib.prune
            m = hub_lib._DATED.match(k)
            if not m: continue
            day = f"{m[2]}-{m[3]}-{m[4]}"
            heavy = m[1] == "news" and len(merged[k].get("env") or "") > 100_000
            short = (datetime.date.today() - datetime.timedelta(days=PHOTO_NEWS_DAYS)).isoformat()
            if day < cut or (heavy and day < short):
                del merged[k]; gone.append((m[1], day))
        if gone and MANIFEST in merged:           # don't list an edition that was just dropped
            man = json.loads(merged[MANIFEST]["env"])
            for kind, day in gone:
                man[kind] = [d for d in man.get(kind) or [] if d != day]
            merged[MANIFEST] = {**merged[MANIFEST], "env": json.dumps(man, separators=(",", ":"))}
        out = adb.plan("todos/" + doc, before, vers, {"files": merged}, outdir)
        files += out["files"]; deletes += out["deletes"]
    json.dump({"files": files, "deletes": deletes}, open(os.path.join(outdir, "writes.json"), "w"), indent=1)
    print(f"{len(files)} hub docs to write, {len(deletes)} to delete -> {outdir}/writes.json")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
