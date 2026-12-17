#!/usr/bin/env python3
"""Daily price history for the Markets board tiles (Dec 2026 rebuild; the October script was lost).

Writes, encrypted with the site passphrase:
  data/history.json.enc      {"updated", "series": {sym: {"t": [epoch s], "c": [close]}}}   5 years, daily
  data/history_all.json.enc  same shape, all available history, monthly
The page cuts 1W..5Y windows out of the first file and ALL out of the second.
usage: refresh_history.py <passphrase_file> [repo_dir]
"""
import datetime
import json
import os
import sys
import time

import requests

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from dh_crypto import encrypt_json, read_passphrase  # noqa: E402
from refresh_quotes import BOARD_SYMS, HOSTS, UA  # noqa: E402


def fetch_series(sym, rng, interval, session):
    for host in HOSTS:
        try:
            r = session.get(f"{host}/v8/finance/chart/{requests.utils.quote(sym, safe='')}",
                            params={"range": rng, "interval": interval}, timeout=20)
            if r.status_code != 200:
                continue
            res = ((r.json().get("chart") or {}).get("result") or [None])[0]
            if not res:
                continue
            ts = res.get("timestamp") or []
            cl = (((res.get("indicators") or {}).get("quote") or [{}])[0]).get("close") or []
            t, c = [], []
            for a, b in zip(ts, cl):
                if isinstance(b, (int, float)):
                    t.append(int(a)); c.append(round(b, 4))
            if len(t) >= 2:
                return {"t": t, "c": c}
        except Exception as e:  # noqa: BLE001
            print(f"  ! {sym} {rng}: {e}", file=sys.stderr)
    return None


def main():
    if len(sys.argv) < 2:
        print(__doc__.strip().splitlines()[-1], file=sys.stderr)
        return 2
    passphrase = read_passphrase(sys.argv[1])
    repo = sys.argv[2] if len(sys.argv) > 2 else "."
    s = requests.Session()
    s.headers.update({"User-Agent": UA, "Accept": "application/json"})
    now = datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds")
    for name, rng, interval in (("history", "5y", "1d"), ("history_all", "max", "1mo")):
        series = {}
        for sym in BOARD_SYMS:
            h = fetch_series(sym, rng, interval, s)
            if h:
                series[sym] = h
            time.sleep(0.3)
        if not series:
            print(f"{name}: Yahoo returned nothing; keeping the old file")
            continue
        path = os.path.join(repo, "data", f"{name}.json.enc")
        with open(path, "w") as f:
            json.dump(encrypt_json({"updated": now, "series": series}, passphrase), f)
        print(f"wrote {path}: {len(series)}/{len(BOARD_SYMS)} symbols")
    return 0


if __name__ == "__main__":
    sys.exit(main())
