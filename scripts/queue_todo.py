#!/usr/bin/env python3
"""Add a to-do to the Daily Hub list from ANY Claude session (phone, cloud or this Mac).

  python3 scripts/queue_todo.py "<text>" [--kind urgent|chill] [--list personal|work] [--due YYYY-MM-DD]

1. Tries the live list directly (works on Eli's Mac and anywhere Firestore is reachable). Prints ADDED.
2. If that fails, seals the item with data/inbox.pub.pem into data/todo-queue/<id>.json and prints
   QUEUED. Then commit + push that file: Eli's Mac checks the repo every 2 minutes, adds the item
   to the list and deletes the queue file (no GitHub Actions involved).
Needs: requests, cryptography (pip install requests cryptography)."""
import argparse, json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import todo_lib  # noqa: E402

ap = argparse.ArgumentParser()
ap.add_argument("text"); ap.add_argument("--kind", default="urgent", choices=["urgent", "chill"])
ap.add_argument("--list", dest="lst", default="personal", choices=["personal", "work"])
ap.add_argument("--due"); ap.add_argument("--queue-only", action="store_true")
a = ap.parse_args()
item = todo_lib.make_item(a.text, a.kind, a.lst, a.due)
if not a.queue_only:
    try:
        todo_lib.add_items([item])
        print(f"ADDED {item['id']}: {item['text']} ({item['kind']}, {item['list']}{', due ' + a.due if a.due else ''})")
        sys.exit(0)
    except Exception as e:  # noqa: BLE001
        print(f"direct add unavailable here ({type(e).__name__}); queueing through the repo", file=sys.stderr)
repo = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
qdir = os.path.join(repo, "data", "todo-queue"); os.makedirs(qdir, exist_ok=True)
path = os.path.join(qdir, item["id"] + ".json")
json.dump(todo_lib.seal(item, os.path.join(repo, "data", "inbox.pub.pem")), open(path, "w"))
print(f"QUEUED {path} -- now: git add data/todo-queue && git commit -m 'to-do' && git push")
