#!/usr/bin/env python3
"""Append a Word of the Day to the encrypted word bank (data/words.json.enc), skipping a term already in it.
usage: add_word.py <word.json> <passphrase_file> [repo_dir]
word.json: {"term","ipa","respell","pos","definition","example","date"}"""
import json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from dh_crypto import decrypt_json, encrypt_json, read_passphrase  # noqa: E402
if len(sys.argv) < 3:
    sys.exit(__doc__)
pw = read_passphrase(sys.argv[2])
repo = sys.argv[3] if len(sys.argv) > 3 else "."
path = os.path.join(repo, "data", "words.json.enc")
bank = decrypt_json(json.load(open(path)), pw) if os.path.exists(path) else []
w = json.load(open(sys.argv[1]))
if any(str(x.get("term", "")).lower() == str(w.get("term", "")).lower() for x in bank):
    print("already in the bank:", w.get("term"))
else:
    bank.append(w)
    with open(path, "w") as f:
        json.dump(encrypt_json(bank, pw), f)
    print(f"added {w.get('term')}; bank now {len(bank)} words")
