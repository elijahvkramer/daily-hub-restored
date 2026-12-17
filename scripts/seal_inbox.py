#!/usr/bin/env python3
"""Seal an inbox snapshot for the Morning Brief inbox panel.

usage: seal_inbox.py <inbox.json> <passphrase_file> [repo]

<inbox.json> is {"total": n, "items": [{id, threadId, from, email, subject, snippet, date, unread, important}]}
as written by the daily-hub-inbox scheduled task (Gmail connector). Writes data/inbox.json.enc,
encrypted with the site passphrase (the page's openInbox() reads this envelope), then deletes
the plaintext file.
"""
import datetime, json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from dh_crypto import encrypt_json

src, pass_file = sys.argv[1], sys.argv[2]
repo = sys.argv[3] if len(sys.argv) > 3 else "."
d = json.load(open(src))
items = [m for m in d.get("items", []) if isinstance(m, dict)][:8]
for m in items:
    m["snippet"] = str(m.get("snippet", ""))[:200]
out = {"connected": True, "source": "gmail",
       "updated": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"),
       "total": d.get("total", len(items)), "unread": sum(1 for m in items if m.get("unread")),
       "items": items}
pw = open(pass_file, "rb").read().strip()
dst = os.path.join(repo, "data", "inbox.json.enc")
tmp = dst + ".tmp"
json.dump(encrypt_json(out, pw), open(tmp, "w"))
os.replace(tmp, dst)
os.remove(src)
print(f"sealed {len(items)} messages ({out['unread']} unread) -> {dst}")
