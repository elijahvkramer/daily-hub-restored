#!/usr/bin/env python3
"""Run the Daily Hub data refresh in the cloud (Dec 2026) and publish to the Firestore hub.

Same scripts as the Mac's hourly job (refresh_calendar, refresh_quotes, refresh_rates, refresh_sports,
refresh_history, build_news, enrich_news, build_crossword), but with no passphrase and no git:
  - every file a script writes is sealed with the hub public key instead of the passphrase;
  - files a script wrote earlier in this same run can be read back (enrich_news reads build_news);
  - older encrypted files cannot be read, so each script starts fresh, as it does on a first run;
  - the calendar comes from Eli's Google Calendar connector, saved by the scheduled task as events.json;
  - the portfolio symbols come from todos/hubcfg, which the site writes when it is unlocked.
Nothing is committed. Each changed data file is published with scripts/hub_lib.py.

  python3 scripts/cloud_refresh.py <events.json> [--only calendar,quotes,...] [--history] [--dry-run]

events.json: {"<calendar id>": [<event in Google Calendar API shape: summary, start {dateTime|date},
end {dateTime|date}, location, description, eventType>]}, covering this week's Sunday through 400 days out.
Calendar ids are refresh_calendar.CALENDAR_IDS. --history also rebuilds the big price histories (daily).
"""
import base64, datetime, glob, io, json, os, shutil, subprocess, sys, tempfile, time
from contextlib import redirect_stdout

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(HERE)
sys.path.insert(0, HERE)
import dh_crypto  # noqa: E402
import hub_lib  # noqa: E402

PUB = None
SEALED = {}       # ct -> plain object, for files sealed during this run
CFG = {}


def _seal(obj, _pass=None):
    env = hub_lib.seal(obj, PUB)
    SEALED[env["ct"]] = obj
    return env


def _open(env, _pass=None):
    if isinstance(env, dict) and env.get("ct") in SEALED:
        return SEALED[env["ct"]]
    if isinstance(env, dict) and env.get("_holdings"):
        return {"positions": [{"ticker": s} for s in CFG.get("symbols", [])]}
    raise ValueError("older file: not readable in the cloud")


dh_crypto.encrypt_json = _seal
dh_crypto.decrypt_json = _open
dh_crypto.encrypt_bytes = lambda data, _p=None: _seal(json.loads(data))
dh_crypto.decrypt_payload = lambda env, _p=None: json.dumps(_open(env)).encode()
dh_crypto.read_passphrase = lambda _path: b"cloud"


def run(mod, argv):
    sys.argv = [mod + ".py"] + argv
    m = __import__(mod)
    buf = io.StringIO()
    try:
        with redirect_stdout(buf):
            m.main()
    except SystemExit:
        pass
    except Exception as e:  # noqa: BLE001 -- one job must not stop the others
        print(f"  {mod}: failed ({type(e).__name__}: {e})")
        return
    out = buf.getvalue().strip().splitlines()
    print(f"  {mod}: {out[-1] if out else 'done'}")


def main():
    global PUB, CFG
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    only = next((a.split("=", 1)[1].split(",") for a in sys.argv if a.startswith("--only=")), None)
    want = lambda j: only is None or j in only
    dry = "--dry-run" in sys.argv
    if not args:
        print(__doc__); return 2
    events = json.load(open(args[0])) if os.path.exists(args[0]) else None

    if os.environ.get("DH_TEST_PUB_DER"):       # tests: seal with a throwaway key
        PUB = hub_lib.serialization.load_der_public_key(base64.b64decode(open(os.environ["DH_TEST_PUB_DER"]).read()))
    else:
        PUB = hub_lib.public_key()
    r = hub_lib.requests.get(hub_lib.BASE + "hubcfg", headers=hub_lib._h(), timeout=20)
    if r.ok:
        CFG = {k: [x.get("stringValue") for x in v.get("arrayValue", {}).get("values", [])]
               for k, v in r.json().get("fields", {}).items() if "arrayValue" in v}

    work = tempfile.mkdtemp(prefix="dh-cloud-")
    try:
        shutil.copytree(os.path.join(REPO, "data"), os.path.join(work, "data"))
        hold = os.path.join(work, "data", "holdings.json.enc")
        json.dump({"_holdings": True}, open(hold, "w"))     # symbols come from todos/hubcfg
        open(os.path.join(work, "pass"), "w").write("cloud")
        start = time.time() - 1
        P = os.path.join(work, "pass")

        if events is not None and want("calendar"):
            import refresh_calendar as rc
            from zoneinfo import ZoneInfo

            def fetch_events(_creds, cal_id, tmin, tmax):
                out = []
                for ev in events.get(cal_id, []):
                    s = ev.get("start", {}); e = ev.get("end", {})
                    st = s.get("dateTime") or s.get("date"); en = e.get("dateTime") or e.get("date") or st
                    if not st:
                        continue
                    tz = ZoneInfo("America/Chicago")
                    p = lambda x: datetime.datetime.fromisoformat(x.replace("Z", "+00:00")) if "T" in x \
                        else datetime.datetime.fromisoformat(x).replace(tzinfo=tz)
                    if p(en) >= tmin and p(st) < tmax:
                        out.append(dict(ev))
                return out
            rc.get_credentials = lambda _k: None
            rc.fetch_events = fetch_events
            rc.run_companions = lambda *_a: None
            # never carry forward an older edition we cannot read
            for f in glob.glob(os.path.join(work, "data", "calendar", "*.json.enc")):
                os.remove(f)
            run("refresh_calendar", ["none", P, work])
        if want("quotes") and CFG.get("symbols"):
            os.remove(os.path.join(work, "data", "quotes.json.enc")) if os.path.exists(os.path.join(work, "data", "quotes.json.enc")) else None
            run("refresh_quotes", [P, work])
        if want("rates"):
            run("refresh_rates", [P, work])
        if want("sports"):
            run("refresh_sports", [P, work])
        if want("news"):
            for f in glob.glob(os.path.join(work, "data", "news", "*.json.enc")):
                os.remove(f)
            run("build_news", [P, work])
            run("enrich_news", [P, work])
        if "--history" in sys.argv:
            run("refresh_history", [P, work])

        published = 0
        for f in sorted(glob.glob(os.path.join(work, "data", "**", "*.json.enc"), recursive=True)):
            if os.path.getmtime(f) < start or f == hold:
                continue
            rel = os.path.relpath(f, work)
            env = json.load(open(f))
            if env.get("v") != "pk1":
                continue
            if dry:
                print("  would publish", rel)
                if os.environ.get("DH_TEST_OUT"): json.dump(_open(env), open(os.environ["DH_TEST_OUT"], "w"), indent=1)
                continue
            hub_lib.put_env(rel, env); published += 1
            parts = rel.split("/")
            if len(parts) == 3 and parts[1] in ("calendar", "news", "market"):
                hub_lib.add_manifest(parts[1], parts[2][:10])
        print(f"published {published} file(s) to the hub")
    finally:
        shutil.rmtree(work, ignore_errors=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
