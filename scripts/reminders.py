#!/usr/bin/env python3
"""Daily Hub reminders, from any Claude session (phone, cloud or Mac). Needs: pip install requests

The Reminders tab and this script share one record: Firestore doc todos/main, field `reminders`
  {"v": 1, "items": {"<id>": {id, text, due: YYYY-MM-DD, time: "HH:MM" or "", repeat: none|daily|weekly|
   monthly|yearly, alerts: [days before due, 0 = on the day], note, done, doneAt, by: eli|claude,
   created, updated (ms), sent: ["<due>@<days before>", ...], deleted?: true}}}
Each reminder is its own field (reminders.items.<id>) and the newest `updated` wins, so the site and a
session never overwrite each other's edits. Times are US Central. An alert with no time goes off at 8:00 AM.

  python3 scripts/reminders.py list [--all] [--json]
  python3 scripts/reminders.py add "Book date night" --due 2026-12-26 [--time 17:00] [--repeat weekly]
                                   [--alerts 3,1,0] [--note "..."]
  python3 scripts/reminders.py edit <id> [--text ..] [--due ..] [--time ..] [--repeat ..] [--alerts ..] [--note ..]
  python3 scripts/reminders.py done <id>        (a repeating reminder moves on to its next date)
  python3 scripts/reminders.py undo <id>
  python3 scripts/reminders.py remove <id>
  python3 scripts/reminders.py check [--mark] [--json]
      Lists every alert whose time has come and that nobody has been told about yet (newest 3 days only),
      plus anything past due and not done. --mark records the alerts as sent so the next check skips them:
      run it with --mark only after the message to Eli has gone out (or run `mark-sent` afterwards).
  python3 scripts/reminders.py mark-sent <id> <key> [<key> ...]
"""
import argparse, datetime as dt, json, random, string, sys, time
import requests

API_KEY = "AIzaSyBbS7KO_-ji_I82nZZ0UuorW47Unf3BNOE"     # public Firebase web key, same as index.html
DOC = "https://firestore.googleapis.com/v1/projects/daily-hub-todos/databases/(default)/documents/todos/main"
REPEATS = ("none", "daily", "weekly", "monthly", "yearly")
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


class Store:
    def __init__(self):
        self.h = {"Authorization": "Bearer " + _token()}

    def read(self):
        r = requests.get(DOC, headers=self.h, timeout=20, params={"mask.fieldPaths": "reminders"})
        r.raise_for_status(); d = r.json()
        rem = dec(d.get("fields", {}).get("reminders", {"mapValue": {}})) or {}
        return (rem.get("items") or {}), d.get("updateTime")

    def write(self, change, tries=6):
        """change(items) edits the dict in place and returns the ids it touched. Re-reads and retries if
        someone else wrote in between, so nothing is lost."""
        for attempt in range(tries):
            items, ut = self.read()
            ids = change(items) or []
            if not ids:
                return items
            now = int(time.time() * 1000)
            for i in ids:
                items[i]["updated"] = max(now, int(items[i].get("updated") or 0) + 1)
            params = [("updateMask.fieldPaths", f"reminders.items.{i}") for i in ids]
            params.append(("updateMask.fieldPaths", "reminders.v"))
            if ut: params.append(("currentDocument.updateTime", ut))
            body = {"fields": {"reminders": {"mapValue": {"fields": {
                "v": enc(1), "items": {"mapValue": {"fields": {i: enc(items[i]) for i in ids}}}}}}}}
            r = requests.patch(DOC, headers=self.h, params=params, json=body, timeout=20)
            if r.status_code == 200:
                return items
            if r.status_code in (400, 409, 412) and ("FAILED_PRECONDITION" in r.text or "ABORTED" in r.text):
                time.sleep(0.5 + attempt); continue      # someone else wrote first: re-read and retry
            r.raise_for_status()
        raise RuntimeError("could not save the reminder after several tries")


# ---------------- dates ----------------
def now_ct():
    return dt.datetime.now(CT)


def parse_date(s):
    return dt.date.fromisoformat(s)


def add_months(d, n):
    m = d.month - 1 + n; y = d.year + m // 12; m = m % 12 + 1
    import calendar
    return dt.date(y, m, min(d.day, calendar.monthrange(y, m)[1]))


def next_due(due, repeat):
    d = parse_date(due)
    if repeat == "daily": return d + dt.timedelta(days=1)
    if repeat == "weekly": return d + dt.timedelta(days=7)
    if repeat == "monthly": return add_months(d, 1)
    if repeat == "yearly": return add_months(d, 12)
    return None


def advance(it, today):
    """Move a repeating reminder past its current date (and past today, if it fell behind)."""
    d = next_due(it["due"], it.get("repeat", "none"))
    while d is not None and d < today:
        d = next_due(d.isoformat(), it["repeat"])
    it["due"] = d.isoformat()


def alert_points(it):
    """(key, when) for each alert of the current occurrence."""
    hh, mm = (it.get("time") or DEFAULT_TIME).split(":")
    due = parse_date(it["due"])
    out = []
    for k in sorted(set(int(x) for x in (it.get("alerts") or [0])), reverse=True):
        day = due - dt.timedelta(days=k)
        out.append((f"{it['due']}@{k}", dt.datetime(day.year, day.month, day.day, int(hh), int(mm), tzinfo=CT), k))
    return out


def live(items):
    return [it for it in items.values() if not it.get("deleted")]


def new_id():
    n, s = int(time.time() * 1000), ""
    while n:
        n, r = divmod(n, 36); s = "0123456789abcdefghijklmnopqrstuvwxyz"[r] + s
    return "r" + s + "".join(random.choice(string.ascii_lowercase + string.digits) for _ in range(4))


def describe(it):
    d = parse_date(it["due"]); t = it.get("time") or ""
    when = d.strftime("%a %b ") + str(d.day)
    if t:
        h, m = map(int, t.split(":")); when += f", {(h % 12) or 12}:{m:02d} {'AM' if h < 12 else 'PM'}"
    bits = [when]
    if it.get("repeat", "none") != "none": bits.append("repeats " + it["repeat"])
    al = [int(x) for x in it.get("alerts") or [0] if int(x) > 0]
    if al: bits.append("heads-up " + ", ".join(f"{x}d" for x in sorted(al, reverse=True)) + " before")
    return f"{it['text']}  ({'; '.join(bits)})"


# ---------------- commands ----------------
def parse_alerts(s):
    if s is None: return None
    vals = sorted({int(x) for x in s.replace(" ", "").split(",") if x != ""}, reverse=True)
    if any(v < 0 or v > 366 for v in vals): raise SystemExit("alerts are days before the due date, 0 to 366")
    return vals or [0]


def check_time(t):
    if t in (None, ""): return t
    h, m = t.split(":"); h, m = int(h), int(m); assert 0 <= h < 24 and 0 <= m < 60
    return f"{h:02d}:{m:02d}"


def cmd_list(st, a):
    items, _ = st.read(); rows = sorted(live(items), key=lambda x: (x.get("done", False), x["due"], x.get("time") or "99"))
    if not a.all: rows = [r for r in rows if not r.get("done")]
    if a.json: print(json.dumps(rows, indent=1)); return
    if not rows: print("No reminders."); return
    for r in rows: print(("[x] " if r.get("done") else "[ ] ") + r["id"] + "  " + describe(r) + (f"  by {r['by']}" if r.get("by") == "claude" else ""))


def cmd_add(st, a):
    parse_date(a.due)
    it = {"id": new_id(), "text": a.text.strip(), "due": a.due, "time": check_time(a.time) or "", "repeat": a.repeat,
          "alerts": parse_alerts(a.alerts) or [0], "note": a.note or "", "done": False, "doneAt": None, "by": "claude",
          "created": int(time.time() * 1000), "sent": []}
    assert it["text"], "empty reminder"
    st.write(lambda items: (items.__setitem__(it["id"], dict(it)), [it["id"]])[1])
    print("ADDED " + it["id"] + "  " + describe(it))


def _one(items, rid):
    if rid not in items or items[rid].get("deleted"): raise SystemExit(f"no reminder {rid}")
    return items[rid]


def cmd_edit(st, a):
    def ch(items):
        it = _one(items, a.id)
        if a.text is not None: it["text"] = a.text.strip()
        if a.due is not None: parse_date(a.due); it["due"] = a.due; it["sent"] = []
        if a.time is not None: it["time"] = check_time(a.time) or ""
        if a.repeat is not None: it["repeat"] = a.repeat
        if a.alerts is not None: it["alerts"] = parse_alerts(a.alerts)
        if a.note is not None: it["note"] = a.note
        return [a.id]
    items = st.write(ch); print("EDITED " + a.id + "  " + describe(items[a.id]))


def cmd_done(st, a):
    today = now_ct().date()
    def ch(items):
        it = _one(items, a.id)
        if it.get("repeat", "none") != "none":
            it["lastDone"] = now_ct().isoformat(timespec="seconds"); advance(it, today); it["sent"] = []
        else:
            it["done"] = True; it["doneAt"] = now_ct().isoformat(timespec="seconds")
        return [a.id]
    items = st.write(ch); it = items[a.id]
    print(("NEXT " + describe(it)) if not it.get("done") else ("DONE " + it["text"]))


def cmd_undo(st, a):
    def ch(items):
        it = _one(items, a.id); it["done"] = False; it["doneAt"] = None; return [a.id]
    st.write(ch); print("REOPENED " + a.id)


def cmd_remove(st, a):
    def ch(items):
        it = _one(items, a.id); it["deleted"] = True; return [a.id]
    st.write(ch); print("REMOVED " + a.id)


def due_now(items, now):
    fire, overdue = [], []
    for it in live(items):
        if it.get("done"): continue
        sent = set(it.get("sent") or [])
        hit = [(key, when, k) for key, when, k in alert_points(it)
               if when <= now and key not in sent and when >= now - dt.timedelta(days=3)]
        if hit:          # only the latest alert matters ("due today" beats "due tomorrow"); all of them get marked
            key, when, k = max(hit, key=lambda x: x[1])
            fire.append({"id": it["id"], "key": key, "keys": [h[0] for h in hit], "text": it["text"], "due": it["due"],
                         "time": it.get("time") or "", "days_before": k, "note": it.get("note") or "", "summary": describe(it)})
        if parse_date(it["due"]) < now.date() and (it.get("repeat", "none") == "none"):
            overdue.append({"id": it["id"], "text": it["text"], "due": it["due"], "summary": describe(it)})
    return fire, overdue


def cmd_check(st, a):
    items, _ = st.read(); now = now_ct(); fire, overdue = due_now(items, now)
    if a.mark and fire:
        def ch(items):
            touched = []
            for f in fire:
                it = items.get(f["id"])
                if it and not it.get("deleted") and it.get("due") == f["due"]:
                    s = list(it.get("sent") or [])
                    add = [k for k in f["keys"] if k not in s]
                    if add: it["sent"] = (s + add)[-20:]; touched.append(f["id"])
            return sorted(set(touched))
        st.write(ch)
    if a.json:
        print(json.dumps({"now": now.isoformat(timespec="minutes"), "alerts": fire, "overdue": overdue, "marked": bool(a.mark)}, indent=1)); return
    if not fire and not overdue: print("Nothing due."); return
    for f in fire:
        lead = "today" if f["days_before"] == 0 else f"in {f['days_before']} day{'s' if f['days_before'] != 1 else ''}"
        print(f"ALERT {f['id']} {' '.join(f['keys'])}  {f['text']} is due {lead}  ({f['summary']})")
    for o in overdue: print(f"OVERDUE {o['id']}  {o['summary']}")


def cmd_mark(st, a):
    def ch(items):
        it = _one(items, a.id); s = list(it.get("sent") or [])
        for k in a.keys:
            if k not in s: s.append(k)
        it["sent"] = s[-20:]; return [a.id]
    st.write(ch); print("MARKED " + a.id)


def main(argv=None):
    ap = argparse.ArgumentParser(description="Daily Hub reminders"); sp = ap.add_subparsers(dest="cmd", required=True)
    p = sp.add_parser("list"); p.add_argument("--all", action="store_true"); p.add_argument("--json", action="store_true")
    p = sp.add_parser("add"); p.add_argument("text"); p.add_argument("--due", required=True); p.add_argument("--time")
    p.add_argument("--repeat", default="none", choices=REPEATS); p.add_argument("--alerts"); p.add_argument("--note")
    p = sp.add_parser("edit"); p.add_argument("id")
    for f in ("text", "due", "time", "alerts", "note"): p.add_argument("--" + f)
    p.add_argument("--repeat", choices=REPEATS)
    for c in ("done", "undo", "remove"): sp.add_parser(c).add_argument("id")
    p = sp.add_parser("check"); p.add_argument("--mark", action="store_true"); p.add_argument("--json", action="store_true")
    p = sp.add_parser("mark-sent"); p.add_argument("id"); p.add_argument("keys", nargs="+")
    a = ap.parse_args(argv); st = Store()
    {"list": cmd_list, "add": cmd_add, "edit": cmd_edit, "done": cmd_done, "undo": cmd_undo, "remove": cmd_remove,
     "check": cmd_check, "mark-sent": cmd_mark}[a.cmd](st, a)


if __name__ == "__main__":
    main()
