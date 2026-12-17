#!/usr/bin/env python3
"""Encrypt a plaintext JSON file for the site. usage: encrypt_calendar.py <in.json> <passphrase_file> <out.json.enc>"""
import json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from dh_crypto import encrypt_json, read_passphrase  # noqa: E402
if len(sys.argv) != 4:
    sys.exit(__doc__)
obj = json.load(open(sys.argv[1]))
with open(sys.argv[3], "w") as f:
    json.dump(encrypt_json(obj, read_passphrase(sys.argv[2])), f)
print("encrypted", sys.argv[1], "->", sys.argv[3])
