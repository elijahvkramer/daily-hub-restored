#!/usr/bin/env python3
"""Daily Hub cross-tab links, from any Claude session. Needs: pip install requests

The tabs share one plain record (Firestore todos/main: `items` = to-dos, `reminders` = the Reminders tab), so links
are just fields on a reminder:  link = {t: "todo"|"bill"|"tx", id: <to-do id or Budget key>, auto: true|false}
and deterministic ids (t_<to-do id>, b_<hash>, s_bg-<hash>), so the site and this script can both run the same rules
and never make a duplicate. The site (link/hub.js) runs the same to-do rules the moment something changes, plus the
Budget rules, which only the unlocked site can run (Budget and the calendar are encrypted with the site passphrase).

  run [--json] [--dry-run]
      To-dos with a due date get a reminder (heads-up the day before and on the day, 8:00 AM). It follows the to-do:
      renamed, re-dated, finished (reminder marked done), due date cleared (reminder removed). A reminder he deleted
      stays deleted until the to-do gets a new date.
  remind-todo <to-do id> --due YYYY-MM-DD [--time HH:MM] [--alerts 1,0] [--why "..."]
      Claude's call: tie a reminder to a to-do that has no due date (say a calendar event makes it urgent). It still
      closes when the to-do is finished, but its date is Claude's, not the to-do's.
  links [--json]          every linked reminder and what it points to

Same rules as link/hub.js todoRules(): keep them in step.
"""
import argparse, datetime as dt, json, os, sys, time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import reminders as R  # noqa: E402

AUTO_ALERTS = [1, 0]
NOTE = "From your to-do list"


def valid_day(s):
    try:
        dt.date.fromisoformat(str(s)); return True
    except Exception:  # noqa: BLE001
        return False


def todo_rules(rem, todos, t, now_ms):
    """Edit rem in place. Returns (touched [(group, id)], report {added, changed, closed, removed})."""
    items, touched = rem["items"], []
    rep = {"added": [], "changed": [], "closed": [], "removed": []}
    open_ = {td["id"]: td for td in todos}
    for td in todos:
        due = td.get("due") or ""
        if not valid_day(due): continue
        rid = "t_" + td["id"]; r = items.get(rid)
        if r and r.get("deleted"):
            if r.get("due") == due and not r.get("autoGone"): continue   # he deleted it: leave it until the to-do is re-dated
            r = None
        if r is None:
            items[rid] = {"id": rid, "text": td["text"], "due": due, "time": "", "repeat": "none", "alerts": AUTO_ALERTS,
                          "note": NOTE, "done": False, "doneAt": None, "by": "link", "created": now_ms, "sent": [],
                          "link": {"t": "todo", "id": td["id"], "auto": True}}
            touched.append(("items", rid)); rep["added"].append({"text": td["text"], "due": due}); continue
        lk = r.get("link") or {}
        ch = False
        if r.get("text") != td["text"]: r["text"] = td["text"]; ch = True
        if lk.get("auto", True) and r.get("due") != due:
            r["due"] = due; r["sent"] = []; ch = True
            if r.get("done") and due >= t.isoformat(): r["done"] = False; r["doneAt"] = None   # re-dated: back on
        if ch: touched.append(("items", rid)); rep["changed"].append({"text": r["text"], "due": r["due"]})
    for rid, r in list(items.items()):
        if not isinstance(r, dict) or r.get("deleted"): continue
        lk = r.get("link") or {}
        if lk.get("t") != "todo": continue
        td = open_.get(lk.get("id"))
        if td is None:
            if not r.get("done"):
                r["done"] = True; r["doneAt"] = dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")
                touched.append(("items", rid)); rep["closed"].append({"text": r.get("text", "")})
        elif lk.get("auto", True) and not valid_day(td.get("due") or "") and not r.get("done"):
            r["deleted"] = True; r["autoGone"] = True; touched.append(("items", rid)); rep["removed"].append({"text": r.get("text", "")})
    return touched, rep


def cmd_run(st, a):
    out = {}
    def ch(rem, todos):
        tch, rep = todo_rules(rem, todos, R.today(), int(time.time() * 1000)); out.update(rep)
        return [] if a.dry_run else tch
    st.write(ch)
    if a.json: print(json.dumps({**out, "dry_run": bool(a.dry_run)}, indent=1)); return
    if not any(out.values()): print("Links are up to date."); return
    for k, v in out.items():
        for x in v: print(f"{k.upper():8} {x.get('text')}" + (f"  (due {x['due']})" if x.get("due") else ""))


def cmd_remind_todo(st, a):
    if not valid_day(a.due): sys.exit("--due must be YYYY-MM-DD")
    got = {}
    def ch(rem, todos):
        td = next((x for x in todos if x["id"] == a.todo_id), None)
        if not td: sys.exit("No open to-do with that id (python3 scripts/reminders.py radar --json lists them).")
        rid = "t_" + td["id"]; old = rem["items"].get(rid) or {}
        rem["items"][rid] = {"id": rid, "text": td["text"], "due": a.due, "time": a.time or "", "repeat": "none",
                             "alerts": R.parse_alerts(a.alerts) or AUTO_ALERTS, "note": a.why or NOTE, "done": False,
                             "doneAt": None, "by": "claude", "created": old.get("created") or int(time.time() * 1000),
                             "sent": [], "link": {"t": "todo", "id": td["id"], "auto": False}}
        got.update(rem["items"][rid]); return [("items", rid)]
    st.write(ch)
    print(f"{got['id']}  {R.describe(got)}  (closes when the to-do is done)")


def cmd_links(st, a):
    rem, todos, _ = st.read(); names = {td["id"]: td["text"] for td in todos}
    rows = [r for r in R.live(rem["items"]) if r.get("link")] + [s for s in R.live(rem["smart"]) if s.get("link")]
    if a.json: print(json.dumps(rows, indent=1, default=str)); return
    if not rows: print("No linked reminders yet."); return
    for r in rows:
        lk = r["link"]; what = {"todo": "to-do", "bill": "Budget bill", "tx": "Budget charge"}.get(lk.get("t"), lk.get("t"))
        extra = f" \u2192 {names.get(lk.get('id'), 'finished to-do')}" if lk.get("t") == "todo" else ""
        print(f"{r['id']}  [{'done' if r.get('done') or r.get('state') in ('done', 'dismissed') else 'open'}] {r.get('text')}  ({what}{extra})")


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sp = p.add_subparsers(dest="cmd", required=True)
    x = sp.add_parser("run"); x.add_argument("--json", action="store_true"); x.add_argument("--dry-run", action="store_true")
    x = sp.add_parser("remind-todo"); x.add_argument("todo_id"); x.add_argument("--due", required=True)
    x.add_argument("--time", default=""); x.add_argument("--alerts", default=""); x.add_argument("--why", default="")
    x = sp.add_parser("links"); x.add_argument("--json", action="store_true")
    a = p.parse_args(); st = R.Store()
    {"run": cmd_run, "remind-todo": cmd_remind_todo, "links": cmd_links}[a.cmd](st, a)


if __name__ == "__main__":
    main()
