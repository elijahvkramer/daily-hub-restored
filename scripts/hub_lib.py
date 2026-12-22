#!/usr/bin/env python3
"""Publish Daily Hub data files to Firestore instead of committing them to GitHub (Dec 2026).

See docs/HUB_DATA.md. The site (hub-data.js) reads Firestore doc todos/hub (todos/hubhist for big
history files) field files.<key>, {at, env}, and uses it when it is newer than the GitHub copy.
Cloud jobs seal with the hub public key in todos/hubkey (made by the site on first unlock), so
they need no passphrase.

  python3 scripts/hub_lib.py put <site path> <plain.json> [--plain]   seal (or store as is) and publish
  python3 scripts/hub_lib.py manifest <kind> <YYYY-MM-DD>             add a date to the hub manifest
  python3 scripts/hub_lib.py status                                    list what the hub holds and when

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


def add_manifest(kind, date):
    cur = _read("hub").get(key_of("data/manifest.json"))
    m = json.loads(cur["env"]) if cur else {}
    m[kind] = sorted(set(m.get(kind, [])) | {date}, reverse=True)[:60]
    m["updated"] = now_iso()
    return put_env("data/manifest.json", m)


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
