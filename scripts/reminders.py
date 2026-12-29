#!/usr/bin/env python3
"""Daily Hub reminders, from any Claude session (phone, cloud or Mac). Needs: pip install requests

The Reminders tab and this script share one record: Firestore doc todos/main, field `reminders`
  {v: 2, items: {dated reminders}, rhythms: {life rhythms}, perks: {card credits}, smart: {Claude's suggestions},
   todo: {per-to-do snooze}}   -- shapes in docs/REMINDERS.md
Each entry is its own field (reminders.<group>.<id>) and the newest `updated` wins, so the site and a session never
overwrite each other's edits. Times are US Central. A dated alert with no time goes off at 8:00 AM.

Dated reminders
  list [--all] [--json]
  add "Book date night" --due 2026-12-26 [--time 17:00] [--repeat none|daily|weekly|monthly|yearly] [--alerts 3,1,0] [--note ..]
  edit <id> [--text ..] [--due ..] [--time ..] [--repeat ..] [--alerts ..] [--note ..]
  done <id> | undo <id> | remove <id>
Life rhythms (soft "it's been a while" nudges)
  rhythms [--json]
  rhythm-add "Flowers for Brooklyn" --every 21 [--cat love|home|car|dog|health|money|work|other] [--last YYYY-MM-DD] [--note ..]
  rhythm-did <id> [--date YYYY-MM-DD]      rhythm-edit <id> [--text ..] [--every N] [--on|--off] [--note ..]
  rhythm-snooze <id> --days 3
Card credits
  perks [--json]          perk-used <id> [--skip]       perk-on <id> | perk-off <id>
Claude's suggestions (the smart layer; one --key per idea, so re-running never duplicates)
  suggest "Order Brooklyn's birthday gift" --key cal-brooklyn-bday-2027 [--why ..] [--on YYYY-MM-DD] [--until YYYY-MM-DD]
          [--source calendar|email|todo|idea] [--kind gift|prep|follow-up|renewal|money|home|other]
  suggestions [--json]    suggest-done <id> | suggest-dismiss <id>
Checking (what the timed check runs)
  check [--json] [--mark] [--max-nudges 3]
      alerts:   dated reminders whose alert time has come and that nobody has been told about (newest per reminder,
                none older than 3 days); overdue: one-time reminders past due and not done;
      nudges:   at most --max-nudges soft nudges: card credits about to lapse unused, Claude's suggestions that are due,
                life rhythms that are due, and (before noon only) one to-do that has sat untouched.
      --mark records all of them as told, so the next check skips them. Run it only after the message has gone out.
  radar [--json]          everything the Radar view shows right now, with no limit and nothing marked
  seed                    add the starter rhythms and Eli's Amex credits if they are missing (safe to re-run)
Links between tabs (to-dos with a due date get a reminder, and so on) live in scripts/links.py.
"""
import argparse, calendar, datetime as dt, json, os, random, re, string, sys, time
import requests

API_KEY = "AIzaSyBbS7KO_-ji_I82nZZ0UuorW47Unf3BNOE"     # public Firebase web key, same as index.html
DOC = "https://firestore.googleapis.com/v1/projects/daily-hub-todos/databases/(default)/documents/todos/main"
GROUPS = ("items", "rhythms", "perks", "smart", "todo")
REPEATS = ("none", "daily", "weekly", "monthly", "yearly")
CATS = ("love", "home", "car", "dog", "health", "money", "work", "other")
DEFAULT_TIME = "08:00"
try:
    from zoneinfo import ZoneInfo
    CT = ZoneInfo("America/Chicago")
except Exception:  # noqa: BLE001  no tz database: fall back to a fixed offset (CST)
    CT = dt.timezone(dt.timedelta(hours=-6))


# ---------------- Firestore REST plumbing ----------------
def _token():
    r = requests.post(f"https://identitytoolkit.googleapis.com/v1/accounts:signUp?key={API_KEY}",
                      json={"returnSecureToken": True}, timeout=20)
    r.raise_for_status()
    return r.json()["idToken"]


def enc(v):
    if v is None: return {"nullValue": None}
    if isinstance(v, bool): return {"booleanValue": v}
    if isinstance(v, int): return {"integerValue": str(v)}
    if isinstance(v, float): return {"doubleValue": v}
    if isinstance(v, str): return {"stringValue": v}
    if isinstance(v, (list, tuple)): return {"arrayValue": {"values": [enc(x) for x in v]}}
    if isinstance(v, dict): return {"mapValue": {"fields": {k: enc(x) for k, x in v.items()}}}
    raise TypeError(type(v))


def dec(v):
    if "nullValue" in v: return None
    if "booleanValue" in v: return v["booleanValue"]
    if "integerValue" in v: return int(v["integerValue"])
    if "doubleValue" in v: return v["doubleValue"]
    if "stringValue" in v: return v["stringValue"]
    if "timestampValue" in v: return v["timestampValue"]
    if "arrayValue" in v: return [dec(x) for x in v["arrayValue"].get("values", [])]
    if "mapValue" in v: return {k: dec(x) for k, x in v["mapValue"].get("fields", {}).items()}
    return None


def seg(s):
    return s if re.fullmatch(r"[A-Za-z_][A-Za-z_0-9]*", s) else "`" + s.replace("\\", "\\\\").replace("`", "\\`") + "`"


class FileStore:
    """The same reads and writes against the Claude artifact's database, through files a Claude session moves
    (scripts/adb.py, docs/ARTIFACT.md). Used when DH_ADB_IN names a db_list file of todos/main/f."""
    def __init__(self):
        import adb
        self.doc = adb.FileDoc("todos/main")

    def read(self):
        d = self.doc.read()
        rem = d.get("reminders") or {}
        rem = {g: (rem.get(g) or {}) for g in GROUPS}
        todos = [t for t in (d.get("items") or []) if isinstance(t, dict) and t.get("id") and not t.get("done")]
        return rem, todos, None

    def write(self, change, tries=1):
        d = self.doc.read()
        rem, todos, _ = self.read()
        touched = sorted(set(change(rem, todos) or []))
        if not touched:
            return rem
        now = int(time.time() * 1000)
        for g, i in touched:
            rem[g][i]["updated"] = max(now, int(rem[g][i].get("updated") or 0) + 1)
        d["reminders"] = {**(d.get("reminders") or {}), **rem, "v": 2}
        out = self.doc.save(d)
        print(f"artifact writes planned: {len(out['files'])} docs in {self.doc.outdir}/writes.json", file=sys.stderr)
        return rem


class Store:
    def __new__(cls, *a, **k):
        if os.environ.get("DH_ADB_IN"):
            return FileStore()
        return super().__new__(cls)

    def __init__(self):
        self.h = {"Authorization": "Bearer " + _token()}

    def read(self):
        r = requests.get(DOC, headers=self.h, timeout=20, params=[("mask.fieldPaths", "reminders"), ("mask.fieldPaths", "items")])
        r.raise_for_status(); d = r.json(); f = d.get("fields", {})
        rem = dec(f.get("reminders", {"mapValue": {}})) or {}
        rem = {g: (rem.get(g) or {}) for g in GROUPS}
        todos = [t for t in (dec(f.get("items", {"arrayValue": {}})) or []) if isinstance(t, dict) and t.get("id") and not t.get("done")]
        return rem, todos, d.get("updateTime")

    def write(self, change, tries=6):
        """change(rem, todos) edits rem in place and returns [(group, id), ...] it touched. Re-reads and retries if
        someone else wrote in between, so nothing is lost."""
        for attempt in range(tries):
            rem, todos, ut = self.read()
            touched = sorted(set(change(rem, todos) or []))
            if not touched:
                return rem
            now = int(time.time() * 1000)
            for g, i in touched:
                rem[g][i]["updated"] = max(now, int(rem[g][i].get("updated") or 0) + 1)
            params = [("updateMask.fieldPaths", f"reminders.{g}.{seg(i)}") for g, i in touched]
            params.append(("updateMask.fieldPaths", "reminders.v"))
            if ut: params.append(("currentDocument.updateTime", ut))
            groups = {}
            for g, i in touched: groups.setdefault(g, {})[i] = enc(rem[g][i])
            body = {"fields": {"reminders": {"mapValue": {"fields": {
                "v": enc(2), **{g: {"mapValue": {"fields": f}} for g, f in groups.items()}}}}}}
            r = requests.patch(DOC, headers=self.h, params=params, json=body, timeout=20)
            if r.status_code == 200:
                return rem
            if r.status_code in (400, 409, 412) and ("FAILED_PRECONDITION" in r.text or "ABORTED" in r.text):
                time.sleep(0.5 + attempt); continue      # someone else wrote first: re-read and retry
            r.raise_for_status()
        raise RuntimeError("could not save after several tries")


# ---------------- dates ----------------
def now_ct(): return dt.datetime.now(CT)
def today(): return now_ct().date()
def D(s): return dt.date.fromisoformat(s)


def add_months(d, n):
    m = d.month - 1 + n; y = d.year + m // 12; m = m % 12 + 1
    return dt.date(y, m, min(d.day, calendar.monthrange(y, m)[1]))


def next_due(due, repeat):
    d = D(due)
    return {"daily": d + dt.timedelta(days=1), "weekly": d + dt.timedelta(days=7), "monthly": add_months(d, 1),
            "yearly": add_months(d, 12)}.get(repeat)


def advance(it, t):
    d = next_due(it["due"], it.get("repeat", "none"))
    while d is not None and d < t:
        d = next_due(d.isoformat(), it["repeat"])
    it["due"] = d.isoformat()


def perk_amt(p, key):
    """Platinum Uber Cash is $15 a month and $35 in December (mirrors perkAmt in reminders/ui.js)."""
    if (p.get("decAmount") is not None or p.get("id") == "plat_uber") and str(key).endswith("-12"):
        return float(p.get("decAmount") if p.get("decAmount") is not None else 35)
    return float(p.get("amount") or 0)

def period(kind, t):
    y, m = t.year, t.month
    if kind == "monthly":
        return f"{y}-{m:02d}", dt.date(y, m, 1), dt.date(y, m, calendar.monthrange(y, m)[1])
    if kind == "quarterly":
        q = (m - 1) // 3 + 1; s = (q - 1) * 3 + 1; e = s + 2
        return f"{y}-Q{q}", dt.date(y, s, 1), dt.date(y, e, calendar.monthrange(y, e)[1])
    if kind == "semiannual":
        h = 1 if m <= 6 else 2
        return f"{y}-H{h}", dt.date(y, 1 if h == 1 else 7, 1), dt.date(y, 6, 30) if h == 1 else dt.date(y, 12, 31)
    return f"{y}", dt.date(y, 1, 1), dt.date(y, 12, 31)


# how many days before a credit lapses it shows on Radar, and when the one nudge goes out
PERK_SHOW = {"monthly": 7, "quarterly": 21, "semiannual": 30, "annual": 45}
PERK_NUDGE = {"monthly": 4, "quarterly": 10, "semiannual": 21, "annual": 30}
STALE_DAYS = {"urgent": 7, "chill": 21}


def todo_born(tid):
    m = re.match(r"[0-9a-z]{8}", tid or "")
    if not m: return None
    ms = int(m.group(0), 36)
    return dt.datetime.fromtimestamp(ms / 1000, CT).date() if 1.5e12 < ms < 4e12 else None


def alert_points(it):
    hh, mm = (it.get("time") or DEFAULT_TIME).split(":")
    due = D(it["due"]); out = []
    for k in sorted(set(int(x) for x in (it.get("alerts") or [0])), reverse=True):
        day = due - dt.timedelta(days=k)
        out.append((f"{it['due']}@{k}", dt.datetime(day.year, day.month, day.day, int(hh), int(mm), tzinfo=CT), k))
    return out


def live(g):
    return [e for e in g.values() if isinstance(e, dict) and not e.get("deleted")]


def new_id(p="r"):
    n, s = int(time.time() * 1000), ""
    while n:
        n, r = divmod(n, 36); s = "0123456789abcdefghijklmnopqrstuvwxyz"[r] + s
    return p + s + "".join(random.choice(string.ascii_lowercase + string.digits) for _ in range(4))


def fmt_day(d):
    t = today()
    if d == t: return "today"
    if d == t + dt.timedelta(days=1): return "tomorrow"
    return d.strftime("%a %b ") + str(d.day)


def describe(it):
    d = D(it["due"]); tm = it.get("time") or ""
    when = d.strftime("%a %b ") + str(d.day)
    if tm:
        h, m = map(int, tm.split(":")); when += f", {(h % 12) or 12}:{m:02d} {'AM' if h < 12 else 'PM'}"
    bits = [when]
    if it.get("repeat", "none") != "none": bits.append("repeats " + it["repeat"])
    al = [int(x) for x in it.get("alerts") or [0] if int(x) > 0]
    if al: bits.append("heads-up " + ", ".join(f"{x}d" for x in sorted(al, reverse=True)) + " before")
    return f"{it['text']}  ({'; '.join(bits)})"


# ---------------- the radar: the same rules the page uses (reminders/ui.js) ----------------
def rhythm_state(r, t):
    if not r.get("on", True): return None
    every = int(r.get("every") or 30)
    last = D(r["last"]) if r.get("last") else None
    due = (last + dt.timedelta(days=every)) if last else t
    if r.get("snoozeTo") and D(r["snoozeTo"]) > t: return None
    soon = max(1, round(every * 0.15))
    if t < due - dt.timedelta(days=soon): return None
    since = (t - last).days if last else None
    late = (t - due).days
    return {"due": due, "since": since, "late": late, "every": every}


def radar(rem, todos, t=None, morning=True):
    t = t or today(); out = []
    for p in live(rem["perks"]):
        if not p.get("on", True): continue
        pk, start, end = period(p.get("period", "monthly"), t)
        if (p.get("used") or {}).get(pk) or (p.get("skip") or {}).get(pk): continue
        left = (end - t).days
        if left > PERK_SHOW.get(p.get("period"), 7): continue
        out.append({"group": "perks", "id": p["id"], "key": f"{pk}@end", "rank": 0, "sort": left,
                    "nudge": left <= PERK_NUDGE.get(p.get("period"), 4),
                    "text": f"Use your {p['card']} {p['name']} (${perk_amt(p, pk):g}) — {'last day' if left == 0 else str(left) + ' days left'}",
                    "why": p.get("note") or f"It resets {fmt_day(end + dt.timedelta(days=1))} and does not roll over."})
    for s in live(rem["smart"]):
        st = s.get("state", "new")
        if st in ("done", "dismissed"): continue
        if st == "snoozed" and s.get("snoozeTo") and D(s["snoozeTo"]) > t: continue
        if s.get("on") and D(s["on"]) > t: continue
        if s.get("until") and D(s["until"]) < t: continue
        out.append({"group": "smart", "id": s["id"], "key": "sent", "rank": 1, "sort": 0, "nudge": not s.get("sentAt"),
                    "text": s["text"], "why": s.get("why") or ""})
    for r in live(rem["rhythms"]):
        st = rhythm_state(r, t)
        if not st: continue
        recent = any(D(x) > t - dt.timedelta(days=3) for x in (r.get("nudged") or []) if re.fullmatch(r"\d{4}-\d\d-\d\d", x))
        since = (f"It's been {st['since']} days" if st["since"] is not None and not r.get("guess")
                 else "No date logged yet, so this is a first check-in")
        out.append({"group": "rhythms", "id": r["id"], "key": t.isoformat(), "rank": 2, "sort": -st["late"] / st["every"],
                    "nudge": st["late"] >= 0 and not recent, "text": r["text"],
                    "why": f"{since} (you aim for every {st['every']})." + (" " + r["note"] if r.get("note") else "")})
    snooze = rem["todo"]
    stale = []
    # a to-do with its own open reminder (scripts/links.py, link/hub.js) is already covered by that reminder's alerts
    linked = {(r.get("link") or {}).get("id") for r in live(rem["items"]) if (r.get("link") or {}).get("t") == "todo" and not r.get("done")}
    for td in todos:
        born = todo_born(td["id"]); s = snooze.get(td["id"]) or {}
        if td["id"] in linked: continue
        if s.get("snoozeTo") and D(s["snoozeTo"]) > t: continue
        late_due = td.get("due") and D(td["due"]) < t
        age = (t - born).days if born else None
        if not late_due and (age is None or age < STALE_DAYS.get(td.get("kind"), 21)): continue
        recent = any(D(x) > t - dt.timedelta(days=7) for x in (s.get("nudged") or []))
        stale.append({"group": "todo", "id": td["id"], "key": t.isoformat(), "rank": 3, "sort": -(age or 0),
                      "nudge": morning and not recent, "text": f"To-do: {td['text']}",
                      "why": (f"It was due {fmt_day(D(td['due']))}." if late_due else f"It's been on your list {age} days.")})
    out += sorted(stale, key=lambda x: x["sort"])
    return sorted(out, key=lambda x: (x["rank"], x["sort"]))


def autopaid(it):
    """Eli, Dec 29 2026: every bill and subscription is on autopay; only rent is paid by hand. A bill reminder from
    Budget for anything else is never posted."""
    return (it.get("link") or {}).get("t") == "bill" and not re.search(r"\brent\b", it.get("text") or "", re.I)


def due_alerts(rem, now):
    fire, overdue = [], []
    for it in live(rem["items"]):
        if it.get("done") or not it.get("due"): continue
        if autopaid(it): continue
        sent = set(it.get("sent") or [])
        hit = [(k, w, d) for k, w, d in alert_points(it) if w <= now and k not in sent and w >= now - dt.timedelta(days=3)]
        if hit:   # only the latest alert matters ("due today" beats "due tomorrow"); all of them get marked
            key, when, k = max(hit, key=lambda x: x[1])
            fire.append({"id": it["id"], "key": key, "keys": [h[0] for h in hit], "text": it["text"], "due": it["due"],
                         "time": it.get("time") or "", "days_before": k, "note": it.get("note") or "", "summary": describe(it)})
        if D(it["due"]) < now.date() and it.get("repeat", "none") == "none":
            overdue.append({"id": it["id"], "text": it["text"], "due": it["due"], "summary": describe(it)})
    return fire, overdue


# ---------------- starter content ----------------
def starter_rhythms(t):
    # (id, text, every, cat, days until first nudge, note)
    rows = [
        ("rh_flowers", "Get Brooklyn flowers", 21, "love", 6, "Not tied to a date, which is what makes it land."),
        ("rh_card", "Write Brooklyn a handwritten card", 30, "love", 12, ""),
        ("rh_datenight", "Plan a date night with Brooklyn", 14, "love", 3, "Book it ahead so it actually happens."),
        ("rh_budget", "Look over the Budget tab", 30, "money", 9, ""),
        ("rh_dogmeds", "Give the dog flea, tick and heartworm meds", 30, "dog", 5, ""),
        ("rh_hvac", "Change the HVAC air filter", 90, "home", 20, "Check with the landlord if it's theirs to change."),
        ("rh_smoke", "Test the smoke detectors", 180, "home", 40, ""),
        ("rh_tires", "Rotate the Tesla's tires", 180, "car", 50, "Tesla suggests about every 6,250 miles."),
        ("rh_wipers", "Replace the wiper blades", 365, "car", 75, ""),
        ("rh_dentist", "Book a dental cleaning", 180, "health", 30, ""),
        ("rh_physical", "Book a yearly physical", 365, "health", 60, ""),
    ]
    out = {}
    for rid, text, every, cat, first, note in rows:
        last = t + dt.timedelta(days=first - every)
        out[rid] = {"id": rid, "text": text, "every": every, "cat": cat, "last": last.isoformat(), "on": True,
                    "note": note, "snoozeTo": "", "nudged": [], "by": "claude", "starter": True, "guess": True}
    return out


def starter_perks():
    # Amex credits as listed for 2026 (checked Dec 22, 2026). All reset on the calendar, none roll over.
    rows = [
        ("plat_uber", "Platinum", "Uber Cash", 15, "monthly", True, "Loads in the Uber app on the 1st ($35 in December)."),
        ("plat_resy", "Platinum", "Resy dining credit", 100, "quarterly", True, "At Resy restaurants, paid with the card. Needs enrollment."),
        ("plat_lulu", "Platinum", "lululemon credit", 75, "quarterly", True, "In store or online. Needs enrollment."),
        ("plat_digital", "Platinum", "Digital entertainment credit", 25, "monthly", True, "Disney+, Hulu, ESPN+, Peacock, NYT, WSJ and others. Needs enrollment."),
        ("plat_hotel", "Platinum", "Hotel credit", 300, "semiannual", True, "Fine Hotels + Resorts or Hotel Collection through Amex Travel. From Jan 1, 2027 it needs a two-night stay."),
        ("plat_airline", "Platinum", "Airline fee credit", 200, "annual", True, "Incidental fees on the one airline you picked."),
        ("plat_clear", "Platinum", "CLEAR+ credit", 219, "annual", False, ""),
        ("plat_walmart", "Platinum", "Walmart+ credit", 12.95, "monthly", False, "Covers a monthly Walmart+ membership."),
        ("plat_oura", "Platinum", "Oura Ring credit", 200, "annual", False, "Needs enrollment."),
        ("plat_uberone", "Platinum", "Uber One credit", 120, "annual", False, "Covers an Uber One membership billed to the card."),
        ("gold_uber", "Gold", "Uber Cash", 10, "monthly", True, "Loads in the Uber app on the 1st."),
        ("gold_dining", "Gold", "Dining credit", 10, "monthly", True, "Grubhub, Five Guys, Cheesecake Factory, Buffalo Wild Wings or Wonder. Needs enrollment."),
        ("gold_dunkin", "Gold", "Dunkin' credit", 7, "monthly", True, "Needs enrollment."),
        ("gold_resy", "Gold", "Resy credit", 50, "semiannual", True, "Needs enrollment."),
    ]
    return {pid: {"id": pid, "card": card, "name": name, "amount": amt, "period": per, "on": on, "note": note,
                  "used": {}, "skip": {}, "nudged": []} for pid, card, name, amt, per, on, note in rows}


# ---------------- commands ----------------
def parse_alerts(s):
    if s is None: return None
    vals = sorted({int(x) for x in s.replace(" ", "").split(",") if x != ""}, reverse=True)
    if any(v < 0 or v > 366 for v in vals): raise SystemExit("alerts are days before the due date, 0 to 366")
    return vals or [0]


def check_time(tm):
    if tm in (None, ""): return tm
    h, m = tm.split(":"); h, m = int(h), int(m); assert 0 <= h < 24 and 0 <= m < 60
    return f"{h:02d}:{m:02d}"


def one(rem, g, rid):
    e = rem[g].get(rid)
    if not e or e.get("deleted"): raise SystemExit(f"no {g} entry {rid}")
    return e


def cmd_list(st, a):
    rem, _, _ = st.read(); rows = sorted(live(rem["items"]), key=lambda x: (x.get("done", False), x["due"], x.get("time") or "99"))
    if not a.all: rows = [r for r in rows if not r.get("done")]
    if a.json: print(json.dumps(rows, indent=1)); return
    if not rows: print("No reminders."); return
    for r in rows: print(("[x] " if r.get("done") else "[ ] ") + r["id"] + "  " + describe(r) + ("  by claude" if r.get("by") == "claude" else ""))


def cmd_add(st, a):
    D(a.due)
    it = {"id": new_id(), "text": a.text.strip(), "due": a.due, "time": check_time(a.time) or "", "repeat": a.repeat,
          "alerts": parse_alerts(a.alerts) or [0], "note": a.note or "", "done": False, "doneAt": None, "by": "claude",
          "created": int(time.time() * 1000), "sent": []}
    assert it["text"], "empty reminder"
    st.write(lambda rem, _t: (rem["items"].__setitem__(it["id"], dict(it)), [("items", it["id"])])[1])
    print("ADDED " + it["id"] + "  " + describe(it))


def cmd_edit(st, a):
    def ch(rem, _t):
        it = one(rem, "items", a.id)
        if a.text is not None: it["text"] = a.text.strip()
        if a.due is not None: D(a.due); it["due"] = a.due; it["sent"] = []
        if a.time is not None: it["time"] = check_time(a.time) or ""
        if a.repeat is not None: it["repeat"] = a.repeat
        if a.alerts is not None: it["alerts"] = parse_alerts(a.alerts)
        if a.note is not None: it["note"] = a.note
        return [("items", a.id)]
    rem = st.write(ch); print("EDITED " + a.id + "  " + describe(rem["items"][a.id]))


def cmd_done(st, a):
    def ch(rem, _t):
        it = one(rem, "items", a.id)
        if it.get("repeat", "none") != "none":
            it["lastDone"] = now_ct().isoformat(timespec="seconds"); advance(it, today()); it["sent"] = []
        else:
            it["done"] = True; it["doneAt"] = now_ct().isoformat(timespec="seconds")
        return [("items", a.id)]
    rem = st.write(ch); it = rem["items"][a.id]
    print(("NEXT " + describe(it)) if not it.get("done") else ("DONE " + it["text"]))


def simple(group, fn, label):
    def run(st, a):
        def ch(rem, todos):
            fn(one(rem, group, a.id), a); return [(group, a.id)]
        st.write(ch); print(label + " " + a.id)
    return run


def cmd_rhythms(st, a):
    rem, _, _ = st.read(); rows = sorted(live(rem["rhythms"]), key=lambda r: (not r.get("on", True), r.get("cat", ""), r["text"]))
    if a.json: print(json.dumps(rows, indent=1)); return
    t = today()
    for r in rows:
        last = D(r["last"]) if r.get("last") else None
        nxt = (last + dt.timedelta(days=int(r["every"]))) if last else None
        print(f"{'  ' if r.get('on', True) else 'off'} {r['id']}  {r['text']}  every {r['every']}d  last {r.get('last') or '-'}  next {nxt.isoformat() if nxt else 'now'}"
              + (f"  (snoozed to {r['snoozeTo']})" if r.get("snoozeTo") and D(r["snoozeTo"]) > t else ""))


def cmd_rhythm_add(st, a):
    rid = new_id("rh")
    r = {"id": rid, "text": a.text.strip(), "every": int(a.every), "cat": a.cat, "last": a.last or "", "on": True,
         "note": a.note or "", "snoozeTo": "", "nudged": [], "by": "claude"}
    if a.last: D(a.last)
    st.write(lambda rem, _t: (rem["rhythms"].__setitem__(rid, r), [("rhythms", rid)])[1]); print("ADDED " + rid + "  " + r["text"])


def _did(r, a): r["last"] = (a.date or today().isoformat()); r["snoozeTo"] = ""; r["guess"] = False
def _snooze(r, a): r["snoozeTo"] = (today() + dt.timedelta(days=int(a.days))).isoformat()


def _redit(r, a):
    if a.text is not None: r["text"] = a.text.strip()
    if a.every is not None: r["every"] = int(a.every)
    if a.note is not None: r["note"] = a.note
    if a.on: r["on"] = True
    if a.off: r["on"] = False


def cmd_perks(st, a):
    rem, _, _ = st.read(); rows = sorted(live(rem["perks"]), key=lambda p: (not p.get("on", True), p["card"], p["name"]))
    if a.json: print(json.dumps(rows, indent=1)); return
    t = today()
    for p in rows:
        pk, _, end = period(p["period"], t)
        state = "used" if (p.get("used") or {}).get(pk) else "skipped" if (p.get("skip") or {}).get(pk) else f"open, {(end - t).days}d left"
        print(f"{'  ' if p.get('on', True) else 'off'} {p['id']:14} {p['card']} {p['name']} ${perk_amt(p, pk):g} {p['period']}  {pk}: {state}")


def _perk_used(p, a):
    pk = period(p["period"], today())[0]
    key = "skip" if a.skip else "used"
    p[key] = {**(p.get(key) or {}), pk: True}


def cmd_suggest(st, a):
    key = "s_" + re.sub(r"[^a-z0-9_]+", "_", a.key.lower()).strip("_")[:60]
    for f in (a.on, a.until):
        if f: D(f)
    def ch(rem, _t):
        cur = rem["smart"].get(key)
        if cur and not cur.get("deleted"):
            changed = False
            for k, v in (("text", a.text.strip()), ("why", a.why or cur.get("why", "")), ("on", a.on or cur.get("on", "")),
                         ("until", a.until or cur.get("until", ""))):
                if cur.get(k) != v: cur[k] = v; changed = True
            return [("smart", key)] if changed else []
        rem["smart"][key] = {"id": key, "text": a.text.strip(), "why": a.why or "", "on": a.on or today().isoformat(),
                             "until": a.until or "", "source": a.source, "kind": a.kind, "state": "new", "snoozeTo": "",
                             "sentAt": "", "created": int(time.time() * 1000), "by": "claude"}
        return [("smart", key)]
    rem = st.write(ch); s = rem["smart"][key]
    print(("KEPT " if s.get("state") in ("done", "dismissed") else "SAVED ") + key + f"  [{s.get('state')}] " + s["text"])


def cmd_suggestions(st, a):
    rem, _, _ = st.read(); rows = sorted(live(rem["smart"]), key=lambda s: (s.get("state") != "new", s.get("on", "")))
    if a.json: print(json.dumps(rows, indent=1)); return
    for s in rows: print(f"{s['id']}  [{s.get('state', 'new')}] on {s.get('on') or '-'}  {s['text']}  ({s.get('kind', '')}/{s.get('source', '')})")


def mark(rem, items):
    touched = []
    items = [p for n in items for p in (n.get("parts") or [n])]
    for n in items:
        g = n["group"]; e = rem[g].get(n["id"])
        if g == "todo":
            e = e or {"id": n["id"]}; rem["todo"][n["id"]] = e
        if not e: continue
        if g == "smart":
            e["sentAt"] = now_ct().isoformat(timespec="minutes")
        else:
            e["nudged"] = (list(e.get("nudged") or []) + [n["key"]])[-30:]
        touched.append((g, n["id"]))
    return touched


def cmd_check(st, a):
    rem, todos, _ = st.read(); now = now_ct()
    fire, overdue = due_alerts(rem, now)
    nudges = [n for n in radar(rem, todos, now.date(), morning=now.hour < 12) if n["nudge"]]
    nudges = [n for n in nudges if not (n["group"] == "perks" and n["key"] in (rem["perks"].get(n["id"], {}).get("nudged") or []))]
    perk_n = [n for n in nudges if n["group"] == "perks"]
    if len(perk_n) > 1:      # credits that lapse together go out as one nudge
        parts = [f"{rem['perks'][n['id']]['card']} {rem['perks'][n['id']]['name']} (${perk_amt(rem['perks'][n['id']], n['key'].split('@')[0]):g})" for n in perk_n]
        combo = {"group": "perks", "id": ",".join(n["id"] for n in perk_n), "key": "", "parts": perk_n,
                 "text": f"{len(perk_n)} Amex credits run out soon unused: " + ", ".join(parts),
                 "why": "Mark each one used or skipped on the Reminders tab, and it stops asking."}
        nudges = [combo] + [n for n in nudges if n["group"] != "perks"]
    todo_n = [n for n in nudges if n["group"] == "todo"][:1]
    nudges = ([n for n in nudges if n["group"] != "todo"] + todo_n)[:a.max_nudges]
    if a.mark and (fire or nudges):
        def ch(rem2, _t):
            touched = []
            for f in fire:
                it = rem2["items"].get(f["id"])
                if it and not it.get("deleted") and it.get("due") == f["due"]:
                    s = list(it.get("sent") or []); add = [k for k in f["keys"] if k not in s]
                    if add: it["sent"] = (s + add)[-20:]; touched.append(("items", f["id"]))
            return touched + mark(rem2, nudges)
        st.write(ch)
    clean = [{k: n[k] for k in ("group", "id", "text", "why")} for n in nudges]
    if a.json:
        print(json.dumps({"now": now.isoformat(timespec="minutes"), "alerts": fire, "overdue": overdue, "nudges": clean,
                          "marked": bool(a.mark)}, indent=1)); return
    if not fire and not overdue and not nudges: print("Nothing due."); return
    for f in fire:
        lead = "today" if f["days_before"] == 0 else f"in {f['days_before']} day{'s' if f['days_before'] != 1 else ''}"
        print(f"ALERT {f['id']} {' '.join(f['keys'])}  {f['text']} is due {lead}  ({f['summary']})")
    for o in overdue: print(f"OVERDUE {o['id']}  {o['summary']}")
    for n in clean: print(f"NUDGE {n['group']} {n['id']}  {n['text']} — {n['why']}")


def cmd_radar(st, a):
    rem, todos, _ = st.read(); rows = radar(rem, todos)
    if a.json: print(json.dumps([{k: n[k] for k in ("group", "id", "text", "why", "nudge")} for n in rows], indent=1, default=str)); return
    if not rows: print("Radar is clear."); return
    for n in rows: print(f"{'*' if n['nudge'] else ' '} {n['group']:8} {n['text']} — {n['why']}")


def cmd_seed(st, a):
    def ch(rem, _t):
        touched = []
        for rid, r in starter_rhythms(today()).items():
            if rid not in rem["rhythms"]: rem["rhythms"][rid] = r; touched.append(("rhythms", rid))
        for pid, p in starter_perks().items():
            if pid not in rem["perks"]: rem["perks"][pid] = p; touched.append(("perks", pid))
        return touched
    st.write(ch); print("SEEDED")


def main(argv=None):
    ap = argparse.ArgumentParser(description="Daily Hub reminders"); sp = ap.add_subparsers(dest="cmd", required=True)
    p = sp.add_parser("list"); p.add_argument("--all", action="store_true"); p.add_argument("--json", action="store_true")
    p = sp.add_parser("add"); p.add_argument("text"); p.add_argument("--due", required=True); p.add_argument("--time")
    p.add_argument("--repeat", default="none", choices=REPEATS); p.add_argument("--alerts"); p.add_argument("--note")
    p = sp.add_parser("edit"); p.add_argument("id")
    for f in ("text", "due", "time", "alerts", "note"): p.add_argument("--" + f)
    p.add_argument("--repeat", choices=REPEATS)
    for c in ("done", "undo", "remove"): sp.add_parser(c).add_argument("id")
    p = sp.add_parser("rhythms"); p.add_argument("--json", action="store_true")
    p = sp.add_parser("rhythm-add"); p.add_argument("text"); p.add_argument("--every", required=True, type=int)
    p.add_argument("--cat", default="other", choices=CATS); p.add_argument("--last"); p.add_argument("--note")
    p = sp.add_parser("rhythm-did"); p.add_argument("id"); p.add_argument("--date")
    p = sp.add_parser("rhythm-edit"); p.add_argument("id"); p.add_argument("--text"); p.add_argument("--every", type=int)
    p.add_argument("--note"); p.add_argument("--on", action="store_true"); p.add_argument("--off", action="store_true")
    p = sp.add_parser("rhythm-snooze"); p.add_argument("id"); p.add_argument("--days", type=int, default=3)
    p = sp.add_parser("perks"); p.add_argument("--json", action="store_true")
    p = sp.add_parser("perk-used"); p.add_argument("id"); p.add_argument("--skip", action="store_true")
    sp.add_parser("perk-on").add_argument("id"); sp.add_parser("perk-off").add_argument("id")
    p = sp.add_parser("suggest"); p.add_argument("text"); p.add_argument("--key", required=True); p.add_argument("--why")
    p.add_argument("--on"); p.add_argument("--until")
    p.add_argument("--source", default="idea", choices=("calendar", "email", "todo", "idea"))
    p.add_argument("--kind", default="other", choices=("gift", "prep", "follow-up", "renewal", "money", "home", "other"))
    p = sp.add_parser("suggestions"); p.add_argument("--json", action="store_true")
    sp.add_parser("suggest-done").add_argument("id"); sp.add_parser("suggest-dismiss").add_argument("id")
    p = sp.add_parser("check"); p.add_argument("--mark", action="store_true"); p.add_argument("--json", action="store_true")
    p.add_argument("--max-nudges", type=int, default=3)
    p = sp.add_parser("radar"); p.add_argument("--json", action="store_true")
    sp.add_parser("seed")
    a = ap.parse_args(argv); st = Store()
    cmds = {
        "list": cmd_list, "add": cmd_add, "edit": cmd_edit, "done": cmd_done,
        "undo": simple("items", lambda e, a: e.update(done=False, doneAt=None), "REOPENED"),
        "remove": simple("items", lambda e, a: e.update(deleted=True), "REMOVED"),
        "rhythms": cmd_rhythms, "rhythm-add": cmd_rhythm_add, "rhythm-did": simple("rhythms", _did, "LOGGED"),
        "rhythm-edit": simple("rhythms", _redit, "EDITED"), "rhythm-snooze": simple("rhythms", _snooze, "SNOOZED"),
        "perks": cmd_perks, "perk-used": simple("perks", _perk_used, "MARKED"),
        "perk-on": simple("perks", lambda e, a: e.update(on=True), "ON"), "perk-off": simple("perks", lambda e, a: e.update(on=False), "OFF"),
        "suggest": cmd_suggest, "suggestions": cmd_suggestions,
        "suggest-done": simple("smart", lambda e, a: e.update(state="done"), "DONE"),
        "suggest-dismiss": simple("smart", lambda e, a: e.update(state="dismissed"), "DISMISSED"),
        "check": cmd_check, "radar": cmd_radar, "seed": cmd_seed,
    }
    cmds[a.cmd](st, a)


if __name__ == "__main__":
    main()
