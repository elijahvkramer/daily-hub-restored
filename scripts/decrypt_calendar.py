#!/usr/bin/env python3
"""Decrypt a site data file. usage: decrypt_calendar.py <in.json.enc> <passphrase_file> <out.json>"""
import json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from dh_crypto import decrypt_json, read_passphrase  # noqa: E402
if len(sys.argv) != 4:
    sys.exit(__doc__)
obj = decrypt_json(json.load(open(sys.argv[1])), read_passphrase(sys.argv[2]))
with open(sys.argv[3], "w") as f:
    json.dump(obj, f, ensure_ascii=False, indent=1)
print("decrypted", sys.argv[1], "->", sys.argv[3])
