#!/usr/bin/env python3
"""Publish Daily Hub data files to Firestore instead of committing them to GitHub (Dec 2026).

See docs/HUB_DATA.md. The site (hub-data.js) reads Firestore doc todos/hub (todos/hubhist for big
history files) field files.<key>, {at, env}, and uses it when it is newer than the GitHub copy.
Cloud jobs seal with the hub public key in todos/hubkey (made by the site on first unlock), so
they need no passphrase.

  python3 scripts/hub_lib.py put <site path> <plain.json> [--plain]   seal (or store as is) and publish
  python3 scripts/hub_lib.py manifest <kind> <YYYY-MM-DD>             add a date to the hub manifest
  python3 scripts/hub_lib.py status                                    list what the hub holds and when
  python3 scripts/hub_lib.py publish-dir <repo> <state.json>           publish every data file that changed since
                                                                       the last run, as is (for the Mac's hourly job)

<site path> is the path the page asks for, e.g. data/market/2026-12-23.json.enc or data/inbox.json.enc.
put deletes the plain file after sealing unless --keep is given.
"""
import base64, datetime, json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import requests
import todo_lib
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

BASE = "https://firestore.googleapis.com/v1/projects/daily-hub-todos/databases/(default)/documents/todos/"
BIG = ("data/history.json.enc", "data/history_all.json.enc")
_tok = None


def _h():
    global _tok
    if not _tok:
        _tok = todo_lib._token()
    return {"Authorization": "Bearer " + _tok}


def key_of(path):
    return "".join(c if c.isalnum() else "_" for c in path)


def doc_for(path):
    return "hubhist" if path in BIG else "hub"


def now_iso():
    return datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds")


def public_key():
    r = requests.get(BASE + "hubkey", headers=_h(), timeout=20)
    if r.status_code == 404:
        raise SystemExit("hub key not made yet: Eli needs to open and unlock the Daily Hub once")
    r.raise_for_status()
    pub = r.json()["fields"]["pub"]["stringValue"]
    return serialization.load_der_public_key(base64.b64decode(pub))


def seal(obj, pub=None):
    pub = pub or public_key()
    key, iv = AESGCM.generate_key(bit_length=256), os.urandom(12)
    ct = AESGCM(key).encrypt(iv, json.dumps(obj, separators=(",", ":")).encode(), None)
    k = pub.encrypt(key, padding.OAEP(mgf=padding.MGF1(hashes.SHA256()), algorithm=hashes.SHA256(), label=None))
    b = lambda x: base64.b64encode(x).decode()
    return {"v": "pk1", "kid": "hub", "k": b(k), "iv": b(iv), "ct": b(ct)}


def _read(doc):
    r = requests.get(BASE + doc, headers=_h(), timeout=20)
    if r.status_code == 404:
        return {}
    r.raise_for_status()
    f = r.json().get("fields", {}).get("files", {}).get("mapValue", {}).get("fields", {})
    return {k: {"at": v["mapValue"]["fields"]["at"]["stringValue"], "env": v["mapValue"]["fields"]["env"]["stringValue"]}
            for k, v in f.items()}


def put_env(path, env):
    """Publish one envelope (a dict) under its site path. Only that one entry changes."""
    k = key_of(path)
    body = {"fields": {"files": {"mapValue": {"fields": {k: {"mapValue": {"fields": {
        "at": {"stringValue": now_iso()}, "env": {"stringValue": json.dumps(env, separators=(",", ":"))}}}}}}}}}
    r = requests.patch(BASE + doc_for(path), headers=_h(), timeout=30,
                       params={"updateMask.fieldPaths": f"files.{k}"}, json=body)
    r.raise_for_status()
    back = _read(doc_for(path)).get(k)
    assert back and json.loads(back["env"]) == env, "read-back did not match"
    return back["at"]


KEEP_DAYS = 10
_DATED = __import__("re").compile(r"^data_(calendar|news|market|crossword|close)_(\d{4})_(\d\d)_(\d\d)_json_enc$")


def prune(doc="hub"):
    """Drop dated editions older than KEEP_DAYS so the doc stays far below Firestore's 1 MiB limit."""
    cut = (datetime.date.today() - datetime.timedelta(days=KEEP_DAYS)).isoformat()
    old = [k for k in _read(doc) if (m := _DATED.match(k)) and f"{m[2]}-{m[3]}-{m[4]}" < cut]
    if old:
        params = [("updateMask.fieldPaths", f"files.{k}") for k in old]
        requests.patch(BASE + doc, headers=_h(), timeout=30, params=params, json={"fields": {}}).raise_for_status()
    return len(old)


def add_manifest(kind, date):
    cur = _read("hub").get(key_of("data/manifest.json"))
    m = json.loads(cur["env"]) if cur else {}
    m[kind] = sorted(set(m.get(kind, [])) | {date}, reverse=True)[:60]
    m["updated"] = now_iso()
    return put_env("data/manifest.json", m)


def merge_manifest(local):
    cur = _read("hub").get(key_of("data/manifest.json"))
    m = json.loads(cur["env"]) if cur else {}
    for k, v in local.items():
        if isinstance(v, list):
            m[k] = sorted(set(m.get(k, [])) | set(v), reverse=True)[:60]
    m["updated"] = now_iso()
    return put_env("data/manifest.json", m)


def publish_dir(repo, state_path):
    """Publish changed data files (already encrypted, passphrase or pk1) exactly as they are."""
    import glob, hashlib
    state = json.load(open(state_path)) if os.path.exists(state_path) else {}
    n = 0
    for f in sorted(glob.glob(os.path.join(repo, "data", "**", "*.json.enc"), recursive=True)):
        rel = os.path.relpath(f, repo).replace(os.sep, "/")
        if rel.startswith("data/todo-queue/") or rel.startswith("data/budget/"):
            continue
        raw = open(f, "rb").read()
        h = hashlib.sha256(raw).hexdigest()
        if state.get(rel) == h:
            continue
        m = _DATED.match(key_of(rel))
        if m and f"{m[2]}-{m[3]}-{m[4]}" < (datetime.date.today() - datetime.timedelta(days=KEEP_DAYS)).isoformat():
            continue
        put_env(rel, json.loads(raw))
        state[rel] = h; n += 1
    man = os.path.join(repo, "data", "manifest.json")
    if os.path.exists(man):
        h = hashlib.sha256(open(man, "rb").read()).hexdigest()
        if state.get("data/manifest.json") != h:
            merge_manifest(json.load(open(man))); state["data/manifest.json"] = h
    json.dump(state, open(state_path, "w"), indent=1)
    if n:
        prune()
    return n


def main(a):
    if a[:1] == ["put"] and len(a) >= 3:
        path, src = a[1], a[2]
        obj = json.load(open(src))
        at = put_env(path, obj if "--plain" in a else seal(obj))
        if "--keep" not in a:
            os.remove(src)
        print(f"published {path} at {at}")
    elif a[:1] == ["manifest"] and len(a) == 3:
        print("manifest updated at", add_manifest(a[1], a[2]))
    elif a[:1] == ["publish-dir"] and len(a) == 3:
        print(f"published {publish_dir(a[1], a[2])} changed file(s) to the hub")
    elif a[:1] == ["status"]:
        for d in ("hub", "hubhist"):
            for k, v in sorted(_read(d).items()):
                print(d, k, v["at"], len(v["env"]), "bytes")
        r = requests.get(BASE + "hubkey", headers=_h(), timeout=20)
        print("hub key:", "made " + r.json()["fields"]["made"]["stringValue"] if r.ok else "not made yet")
    else:
        print(__doc__)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
