#!/usr/bin/env python3
"""Hand statements to the Budget tab. Claude reads a PDF/photo/CSV, writes a statements JSON, and runs:

  python3 scripts/budget_seal.py statements.json      then commits data/budget/ and pushes

{"app":"dh-budget-statements","stmts":[{"acct":"gold","from":"2026-11-14","to":"2026-12-13","file":"Amex Gold Dec",
  "rows":[{"d":"2026-11-15","desc":"KROGER #512 FRANKLIN TN","a":"82.15","type":"","cat":"","note":""}]}]}

acct: freedom, gold, plat, check, save, venmo, cashapp (or a new id plus "name" and "kind": card|checking|savings|p2p)
a:    dollars, POSITIVE = money out (purchases, payments sent), NEGATIVE = money in (refunds, card payments
      received on a card, deposits). For cards use type "Payment" on card payments. desc: text as printed.

Optional per row, only when you know better than the page: c (category id), k (s spending, i income, t own transfer),
g (income source, or a note of what kind of line), b (business tag), name (cleaner merchant name).
Optional top level "extra": {"rule/<merchant-key>":{"c":"medical"}, "bill/<id>":{"n":"Rent","a":245000,"every":"month",
"on":"2027-01-01","c":"housing","mk":"<merchant-key>"}, "loan/<id>":{"n","bal","at","pay","mk"}} in cents. Never overwrites.

Sealed with the page's public key (data/budget/pub.pem), so only the unlocked site can read it. The page adds each file
once, skips anything already imported, and works out categories itself. Checks totals before sealing: pass
"total_out" and "total_in" (dollars, both positive) on a stmt, from the statement's own summary, and it must match.
"""
import base64, datetime, json, os, re, sys, uuid
from decimal import Decimal
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

here = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data", "budget")


def check(j):
    assert j.get("app") == "dh-budget-statements" and j.get("stmts"), "not a statements file"
    for s in j["stmts"]:
        out = inn = Decimal(0)
        for r in s["rows"]:
            datetime.date.fromisoformat(r["d"]); assert r["desc"].strip()
            r["a"] = str(r["a"]).replace(",", "").replace("$", ""); a = Decimal(r["a"])
            out, inn = (out + a, inn) if a > 0 else (out, inn - a)
            assert s.get("from", r["d"]) <= r["d"] <= s.get("to", r["d"]) or s.get("loose"), f"{r['d']} is outside the statement period"
        for k, v in (("total_out", out), ("total_in", inn)):
            if k in s:
                want = Decimal(str(s.pop(k)).replace(",", "").replace("$", ""))
                assert want == v, f"{s['acct']}: {k} should be {want}, rows add to {v}"
        print(f"{s['acct']}: {len(s['rows'])} rows, out {out}, in {inn}")


def main(src):
    j = json.load(open(src)); check(j)
    pub = serialization.load_pem_public_key(open(os.path.join(here, "pub.pem"), "rb").read())
    key, iv = AESGCM.generate_key(256), os.urandom(12); b = lambda x: base64.b64encode(x).decode()
    env = {"v": 1, "wk": b(pub.encrypt(key, padding.OAEP(mgf=padding.MGF1(hashes.SHA256()), algorithm=hashes.SHA256(), label=None))),
           "iv": b(iv), "ct": b(AESGCM(key).encrypt(iv, json.dumps(j).encode(), None))}
    name = f"{datetime.date.today():%Y%m%d}-{uuid.uuid4().hex[:8]}.json.enc"
    json.dump(env, open(os.path.join(here, name), "w"))
    ix = os.path.join(here, "index.json"); d = json.load(open(ix)) if os.path.exists(ix) else {"files": []}
    d.setdefault("v2", []).append(name)                                             # "files" is read by older cached pages too
    old = f"{datetime.date.today() - datetime.timedelta(days=90):%Y%m%d}"          # picked up long ago: drop from the repo
    for q in ("files", "v2"):
      for f in [f for f in d.get(q, []) if re.match(r"\d{8}-", f) and f[:8] < old]:
          d[q].remove(f)
          if os.path.exists(os.path.join(here, f)): os.remove(os.path.join(here, f))
    json.dump(d, open(ix, "w")); print("sealed", name)


if __name__ == "__main__":
    main(sys.argv[1])
