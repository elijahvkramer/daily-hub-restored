#!/usr/bin/env python3
"""Move queued to-dos (data/todo-queue/*.json) into the live list. Runs on Eli's Mac.
usage: todo_intake.py <private_key.pem> [repo_dir]   Prints the files it handled; deletes them."""
import json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import todo_lib  # noqa: E402
priv = sys.argv[1]; repo = sys.argv[2] if len(sys.argv) > 2 else "."
q = os.path.join(repo, "data", "todo-queue")
files = sorted(f for f in os.listdir(q) if f.endswith(".json")) if os.path.isdir(q) else []
items, done = [], []
for f in files:
    try:
        items.append(todo_lib.unseal(json.load(open(os.path.join(q, f))), priv)); done.append(f)
    except Exception as e:  # noqa: BLE001
        print(f"  ! cannot open {f}: {e}", file=sys.stderr)
if items:
    added = todo_lib.add_items(items)
    print(f"added {len(added)} of {len(items)} queued to-dos")
for f in done:
    os.remove(os.path.join(q, f)); print("handled", f)
