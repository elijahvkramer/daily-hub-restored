"""Shared to-do plumbing (Dec 2026). The list lives in Firestore doc todos/main, field `items`
(each {id, text, kind: urgent|chill, list: personal|work, done, due?: YYYY-MM-DD}). The site signs in
anonymously with the public web key, so this does the same. Writes are add-if-absent by id with an
updateTime precondition, so a retry or a replay never duplicates and never overwrites a phone edit."""
import base64, json, os, random, string, time
import requests

API_KEY = "AIzaSyBbS7KO_-ji_I82nZZ0UuorW47Unf3BNOE"     # public Firebase web key, same as index.html
DOC = "https://firestore.googleapis.com/v1/projects/daily-hub-todos/databases/(default)/documents/todos/main"


def new_id():
    """Same shape as the page's genId(): base36 time + 5 random chars."""
    n, s = int(time.time() * 1000), ""
    while n:
        n, r = divmod(n, 36); s = "0123456789abcdefghijklmnopqrstuvwxyz"[r] + s
    return s + "".join(random.choice(string.ascii_lowercase + string.digits) for _ in range(5))


def make_item(text, kind="urgent", lst="personal", due=None, item_id=None):
    it = {"id": item_id or new_id(), "text": str(text).strip(), "kind": "chill" if kind == "chill" else "urgent",
          "list": "work" if lst == "work" else "personal", "done": False}
    if due:
        it["due"] = due
    return it


def _token():
    r = requests.post(f"https://identitytoolkit.googleapis.com/v1/accounts:signUp?key={API_KEY}",
                      json={"returnSecureToken": True}, timeout=20)
    r.raise_for_status()
    return r.json()["idToken"]


def _val(v):
    if isinstance(v, bool):
        return {"booleanValue": v}
    return {"stringValue": str(v)}


def add_items(items, tries=6):
    """Add items to the live list. Returns the ids actually added (ids already present are skipped)."""
    if os.environ.get("DH_ADB_IN"):            # the Claude artifact's database, through files (docs/ARTIFACT.md)
        import adb
        doc = adb.FileDoc("todos/main"); d = doc.read()
        cur = d.get("items") or []
        have = {t.get("id") for t in cur if isinstance(t, dict)}
        add = [it for it in items if it["id"] not in have]
        if add:
            d["items"] = cur + add; doc.save(d)
        return [it["id"] for it in add]
    h = {"Authorization": "Bearer " + _token()}
    for attempt in range(tries):
        d = requests.get(DOC, headers=h, timeout=20); d.raise_for_status(); d = d.json()
        cur = d.get("fields", {}).get("items", {}).get("arrayValue", {}).get("values", [])
        have = {v.get("mapValue", {}).get("fields", {}).get("id", {}).get("stringValue") for v in cur}
        add = [it for it in items if it["id"] not in have]
        if not add:
            return []
        vals = cur + [{"mapValue": {"fields": {k: _val(v) for k, v in it.items()}}} for it in add]
        r = requests.patch(DOC, headers=h, timeout=20,
                           params={"updateMask.fieldPaths": "items", "currentDocument.updateTime": d["updateTime"]},
                           json={"fields": {"items": {"arrayValue": {"values": vals}}}})
        if r.status_code == 200:
            return [it["id"] for it in add]
        if r.status_code in (400, 409, 412):          # someone else wrote first: re-read and retry
            time.sleep(0.5 + attempt); continue
        r.raise_for_status()
    raise RuntimeError("could not add the to-do after several retries")


def read_doc(name="todos"):
    h = {"Authorization": "Bearer " + _token()}
    url = DOC.replace("/todos/main", f"/{name}/main")
    r = requests.get(url, headers=h, timeout=20); r.raise_for_status()
    return r.json()


# ---- sealing for the repo queue (cloud sessions that cannot reach Firestore) ----
def seal(item, pub_pem_path):
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import padding
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    pub = serialization.load_pem_public_key(open(pub_pem_path, "rb").read())
    key, iv = AESGCM.generate_key(256), os.urandom(12)
    ct = AESGCM(key).encrypt(iv, json.dumps(item).encode(), None)
    wk = pub.encrypt(key, padding.OAEP(mgf=padding.MGF1(hashes.SHA256()), algorithm=hashes.SHA256(), label=None))
    b = lambda x: base64.b64encode(x).decode()
    return {"v": 1, "wk": b(wk), "iv": b(iv), "ct": b(ct)}


def unseal(blob, priv_pem_path):
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import padding
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    priv = serialization.load_pem_private_key(open(priv_pem_path, "rb").read(), password=None)
    d = lambda x: base64.b64decode(x)
    key = priv.decrypt(d(blob["wk"]), padding.OAEP(mgf=padding.MGF1(hashes.SHA256()), algorithm=hashes.SHA256(), label=None))
    return json.loads(AESGCM(key).decrypt(d(blob["iv"]), d(blob["ct"]), None))


def remove_items(ids, tries=6):
    """Remove items by id (used only to clean up tests). Returns how many were removed."""
    h = {"Authorization": "Bearer " + _token()}
    for attempt in range(tries):
        d = requests.get(DOC, headers=h, timeout=20); d.raise_for_status(); d = d.json()
        cur = d.get("fields", {}).get("items", {}).get("arrayValue", {}).get("values", [])
        keep = [v for v in cur if v.get("mapValue", {}).get("fields", {}).get("id", {}).get("stringValue") not in set(ids)]
        if len(keep) == len(cur):
            return 0
        r = requests.patch(DOC, headers=h, timeout=20,
                           params={"updateMask.fieldPaths": "items", "currentDocument.updateTime": d["updateTime"]},
                           json={"fields": {"items": {"arrayValue": {"values": keep}}}})
        if r.status_code == 200:
            return len(cur) - len(keep)
        time.sleep(0.5 + attempt)
    raise RuntimeError("could not remove")
