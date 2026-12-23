#!/usr/bin/env python3
"""News, sports and rates for the Daily Hub artifact with no Mac (Dec 23, 2026). See docs/CLOUD-FEEDS.md.

Cloud sessions can't reach the publishers (the network blocks them), so a Claude scheduled task gathers the
facts through the Parallel Search connector and writes three plain files in the shapes below. This script
checks them, seals each with the hub public key (no passphrase in the cloud, as hub-data.js expects) and plans
the writes into the artifact's todos/hub record, plus today's news date in the hub manifest. The page's
fetchDataFile() then prefers these hub copies over the old files.

  python3 scripts/cloud_feeds.py check <dir>
  python3 scripts/cloud_feeds.py plan <dir> <hub list file> <hubkey list file> <outdir>
  python3 scripts/cloud_feeds.py cnbc <file of Parallel web_fetch results JSON>   (prints rates.json rows)

<dir> holds any of sports.json, rates.json, news.json (a missing file is skipped). <hub list file> and
<hubkey list file> are db_list(slug, "todos/hub/f") and db_list(slug, "todos/hubkey/f") with as_file=true.
Then db_write_files(slug, files from <outdir>/writes.json "files"). Exit code 1 = a file failed the check.
"""
import base64, datetime, json, os, re, sys
from zoneinfo import ZoneInfo

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import adb  # noqa: E402

CT = ZoneInfo("America/Chicago")
TEAMS = {"UK": "Kentucky Basketball", "NYG": "New York Giants", "USC": "USC Football"}
TEAM_KEYS = {"uk": "Kentucky Basketball", "nyg": "New York Giants", "usc": "USC Football"}
SPORTS = ["nfl", "cfb", "mcbb", "nba", "golf", "ufc", "tennis"]
SECTIONS = ["Military & Conflict", "Politics & Policy", "Business & Markets", "Tech & AI", "World", "Sports", "Random"]
DAY = re.compile(r"^\d{4}-\d\d-\d\d$")


def now_iso():
    return datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds")


def https(u):
    return isinstance(u, str) and u.startswith("https://") and len(u) < 600 and " " not in u


def parse_when(s):
    try:
        d = datetime.datetime.fromisoformat(str(s).replace("Z", "+00:00"))
        return d if d.tzinfo else d.replace(tzinfo=CT)
    except Exception:  # noqa: BLE001
        return None


# ---------------- checks ----------------
def check_game(g, where, errs, done):
    if g is None:
        return
    if not isinstance(g, dict):
        errs.append(f"{where}: not an object"); return
    if not DAY.match(str(g.get("date", ""))): errs.append(f"{where}.date: YYYY-MM-DD")
    if not isinstance(g.get("time"), str): errs.append(f"{where}.time: text like '7 PM CT' or 'TBD'")
    if not re.match(r"^(vs\. |@ ).+", str(g.get("label", ""))): errs.append(f"{where}.label: 'vs. Opponent' or '@ Opponent'")
    if not isinstance(g.get("home"), bool): errs.append(f"{where}.home: true or false")
    if g.get("completed") is not done: errs.append(f"{where}.completed: {str(done).lower()}")
    if g.get("url") is not None and not https(g.get("url")): errs.append(f"{where}.url: https link or null")
    if done and not re.match(r"^(W|L|T) \d+[–-]\d+$|^Final$", str(g.get("result", ""))): errs.append(f"{where}.result: like 'W 24–17'")


def check_sports(d, errs):
    teams = d.get("teams")
    if not isinstance(teams, list) or not teams: errs.append("sports.teams: a list"); return
    today = datetime.datetime.now(CT).date().isoformat()
    for i, t in enumerate(teams):
        w = f"sports.teams[{i}]"
        if t.get("short") not in TEAMS: errs.append(f"{w}.short: one of {', '.join(TEAMS)}"); continue
        t["name"] = TEAMS[t["short"]]
        if t.get("record") is not None and not re.match(r"^\d+-\d+(-\d+)?$", str(t["record"])): errs.append(f"{w}.record: like '8-5-1' or null")
        check_game(t.get("next"), w + ".next", errs, False)
        check_game(t.get("last"), w + ".last", errs, True)
        if t.get("next") and str(t["next"].get("date", "")) < today: errs.append(f"{w}.next.date is in the past")
        if t.get("last") and str(t["last"].get("date", "9")) > today: errs.append(f"{w}.last.date is in the future")
    d.setdefault("updated", now_iso())


def check_rates(d, errs):
    for key in ("rates", "prices"):
        rows = d.get(key)
        if not isinstance(rows, list): errs.append(f"rates.{key}: a list"); continue
        for i, r in enumerate(rows):
            w = f"rates.{key}[{i}]"
            if not isinstance(r.get("label"), str) or not r["label"]: errs.append(f"{w}.label")
            if not re.match(r"^\$?[\d,]+(\.\d+)?%?$", str(r.get("value", ""))): errs.append(f"{w}.value: like '4.14%' or '$2,071'")
            if "pct" in r and r["pct"] is not None and not isinstance(r["pct"], (int, float)): errs.append(f"{w}.pct: a number or null")
    if not d.get("rates") and not d.get("prices"): errs.append("rates: no rows")
    d.setdefault("updated", now_iso()); d.setdefault("sources", "")


def check_news(d, errs):
    now = datetime.datetime.now(CT)
    window = 72 if now.weekday() == 0 else 36
    d["date"] = now.date().isoformat()
    secs = d.get("sections")
    if not isinstance(secs, list): errs.append("news.sections: a list"); return
    seen, keep = set(), []
    for i, s in enumerate(secs):
        if s.get("title") not in SECTIONS: errs.append(f"news.sections[{i}].title: one of {SECTIONS}"); continue
        items = []
        for j, it in enumerate(s.get("items") or []):
            w = f"news.{s['title']}[{j}]"
            if not isinstance(it.get("lead"), str) or not (8 <= len(it["lead"]) <= 200): errs.append(f"{w}.lead: the headline"); continue
            if not https(it.get("url")): errs.append(f"{w}.url: the article's https link"); continue
            if it["url"] in seen: continue
            p = parse_when(it.get("published"))
            if not p: errs.append(f"{w}.published: ISO time"); continue
            if (now - p).total_seconds() > window * 3600: continue          # too old for today's edition: dropped
            it["published"] = p.isoformat()
            it["body"] = str(it.get("body") or "")[:900]
            it["source"] = str(it.get("source") or "")[:60]
            if it.get("img") and not https(it["img"]): it.pop("img")
            if s["title"] == "Sports":
                if it.get("group") not in ("Favorites", "General"): errs.append(f"{w}.group: Favorites or General"); continue
                if it["group"] == "Favorites" and it.get("team") not in TEAM_KEYS: errs.append(f"{w}.team: uk, nyg or usc"); continue
                if it["group"] == "Favorites": it["kicker"] = TEAM_KEYS[it["team"]]
                if it["group"] == "General" and it.get("sport") not in SPORTS: errs.append(f"{w}.sport: one of {', '.join(SPORTS)}"); continue
            seen.add(it["url"]); items.append(it)
        if len(items) >= 2:
            keep.append({"title": s["title"], "items": items})
    keep.sort(key=lambda s: SECTIONS.index(s["title"]))
    if len(keep) < 3: errs.append(f"news: only {len(keep)} sections with 2+ fresh stories (need 3)")
    d["sections"] = keep
    lead = [it for s in keep[:2] for it in s["items"]]
    d.setdefault("headline", lead[0]["lead"] if lead else "Today's news")
    d.setdefault("subtitle", lead[1]["lead"] if len(lead) > 1 else "")
    d["dateline"] = now.strftime("%A, %B ") + str(now.day) + now.strftime(", %Y")
    d["eyebrow"] = "Weekend Roundup" if now.weekday() == 0 else "Daily Briefing"
    d["sources"] = ", ".join(sorted({it["source"] for s in keep for it in s["items"] if it["source"]}))
    d["built"] = now.isoformat(timespec="seconds")
    d["generator"] = "cloud_feeds.py (Claude scheduled task, Parallel Search)"
    d["builderVersion"] = 100


CHECKS = {"sports.json": ("data/sports.json.enc", check_sports), "rates.json": ("data/rates.json.enc", check_rates),
          "news.json": (None, check_news)}


def load_dir(folder):
    out, errs = {}, []
    for fn, (path, fn_check) in CHECKS.items():
        p = os.path.join(folder, fn)
        if not os.path.exists(p): continue
        try:
            d = json.load(open(p))
        except Exception as e:  # noqa: BLE001
            errs.append(f"{fn}: not JSON ({e})"); continue
        e2 = []; fn_check(d, e2)
        if e2: errs += [f"{fn}: {x}" for x in e2]
        else: out[path or f"data/news/{d['date']}.json.enc"] = d
    return out, errs


# ---------------- sealing (same envelope as hub_lib.seal) ----------------
def seal(obj, pub_der_b64):
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import padding
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    pub = serialization.load_der_public_key(base64.b64decode(pub_der_b64))
    key, iv = AESGCM.generate_key(bit_length=256), os.urandom(12)
    ct = AESGCM(key).encrypt(iv, json.dumps(obj, separators=(",", ":")).encode(), None)
    k = pub.encrypt(key, padding.OAEP(mgf=padding.MGF1(hashes.SHA256()), algorithm=hashes.SHA256(), label=None))
    b = lambda x: base64.b64encode(x).decode()
    return {"v": "pk1", "kid": "hub", "k": b(k), "iv": b(iv), "ct": b(ct)}


def key_of(path):
    return re.sub(r"[^A-Za-z0-9]", "_", path)


def plan(folder, hub_list, key_list, outdir):
    files, errs = load_dir(folder)
    for e in errs: print("  ! " + e)
    if not files:
        print("nothing to write"); return 1 if errs else 0
    pub = (adb.from_docs(adb.load_list(key_list)[0]) or {}).get("pub")
    if not pub: raise SystemExit("no hub key in todos/hubkey: Eli needs to open and unlock the Daily Hub once")
    docs, vers = adb.load_list(hub_list)
    hub = adb.from_docs(docs)
    hub.setdefault("files", {})
    at = now_iso()
    for path, obj in files.items():
        hub["files"][key_of(path)] = {"at": at, "env": json.dumps(seal(obj, pub), separators=(",", ":"))}
        print(f"  sealed {path}")
    news = [p for p in files if p.startswith("data/news/")]
    if news:
        mk = key_of("data/manifest.json"); cur = hub["files"].get(mk)
        m = json.loads(cur["env"]) if cur else {}
        m["news"] = sorted(set(m.get("news", [])) | {p.split("/")[-1][:10] for p in news}, reverse=True)[:60]
        m["updated"] = at
        hub["files"][mk] = {"at": at, "env": json.dumps(m, separators=(",", ":"))}
    r = adb.plan("todos/hub", docs, vers, hub, outdir)
    if r["deletes"]:
        raise SystemExit("refusing: this plan would delete hub files")
    print(f"{len(r['files'])} docs to write -> {outdir}/writes.json")
    return 1 if errs else 0


# ---------------- CNBC quotes from Parallel web_fetch results ----------------
CNBC_ROWS = [("US3M", "3-mo T-bill"), ("US6M", "6-mo T-bill"), ("US1Y", "1-yr Treasury"), ("US2Y", "2-yr Treasury"),
             ("US5Y", "5-yr Treasury"), ("US10Y", "10-yr Treasury"), ("US30Y", "30-yr Treasury")]


def cnbc(results_file):
    """Reads a saved web_fetch answer (its "results" list) for CNBC restQuote URLs, one symbol each,
    and prints rates rows in rates.json's shape (the same fields artifact/net.js reads)."""
    res = json.load(open(results_file))
    res = res.get("results", res) if isinstance(res, dict) else res
    text = {}
    for r in res:
        m = re.search(r"symbols=([^&]+)", r.get("url", ""))
        if m: text[m.group(1).replace("%40", "@")] = (r.get("full_content") or "") + " ".join(r.get("excerpts") or [])
    rows = []
    for sym, label in CNBC_ROWS:
        t = text.get(sym, "")
        last = re.search(r'"last"\s*:\s*"?([\d.]+)', t); ch = re.search(r'"change"\s*:\s*"?(-?[\d.]+|UNCH)', t)
        if not last: continue
        v = float(last.group(1)); note = ""
        if ch and ch.group(1) != "UNCH":
            bp = round(float(ch.group(1)) * 100); note = (f"{'+' if bp > 0 else ''}{bp} bp") if bp else "flat"
        elif ch: note = "flat"
        rows.append({"label": label, "value": f"{v:.2f}%", "note": note})
    print(json.dumps(rows, indent=1))


if __name__ == "__main__":
    a = sys.argv[1:]
    if a[:1] == ["check"] and len(a) == 2:
        f, e = load_dir(a[1]); [print("  ! " + x) for x in e]; print(f"{len(f)} file(s) pass: {', '.join(f)}"); sys.exit(1 if e else 0)
    if a[:1] == ["plan"] and len(a) == 5:
        sys.exit(plan(*a[1:]))
    if a[:1] == ["cnbc"] and len(a) == 2:
        cnbc(a[1]); sys.exit(0)
    print(__doc__); sys.exit(2)
