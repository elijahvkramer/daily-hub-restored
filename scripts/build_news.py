#!/usr/bin/env python3
"""Build today's News edition (data/news/<date>.json.enc) from real publisher feeds.

Why (Dec 2026): the old edition was written by a Claude job on GitHub Actions. That job was
one of the reasons GitHub disabled the original repo, so it is gone, and with it every news
story on the site. This replaces it with a plain script that runs on Eli's Mac as a companion
of refresh_calendar.py (the hourly job), so it needs no GitHub Actions, no API key and no
Claude run.

Rules it enforces (Eli's standing requirements):
  * every section carries several stories -- never one, never zero (a thin section is topped up
    from Google News' topic feed; a section that still cannot reach 2 fresh stories is dropped
    rather than shown half-empty)
  * no story older than its edition window: 30 hours (Mondays 72, to cover the weekend);
    the dates come from the feeds themselves, never guessed
  * real photos: the feed's own image, else the article's og:image
  * Sports: "Favorites" = Kentucky men's basketball, NY Giants, USC football; "General" =
    NFL, men's college basketball, college football, NBA, PGA Tour, UFC, tennis
  * a "Random" section of offbeat stories

Rebuilds at most every REBUILD_HOURS so it does not rewrite the file every run.
Usage: python3 build_news.py <passphrase_file> [repo_dir] [--force] [--dry-run]
Always exits 0: news must never fail the calendar refresh.
"""
import concurrent.futures as cf
import datetime
import email.utils
import html
import json
import os
import re
import sys
import urllib.request
import xml.etree.ElementTree as ET
from zoneinfo import ZoneInfo

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from dh_crypto import decrypt_json, encrypt_json, read_passphrase  # noqa: E402

CT = ZoneInfo("America/Chicago")
REBUILD_HOURS = 2
UA = ("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36")
GN = "https://news.google.com/rss/headlines/section/topic/{}?hl=en-US&gl=US&ceid=US:en"
ESPN = "https://site.api.espn.com/apis/site/v2/sports/{}/news?limit=25{}"

# (title, feeds, Google News fallback topic, target count, max age override in hours)
SECTIONS = [
    ("World", [
        "https://feeds.bbci.co.uk/news/world/rss.xml",
        "https://www.theguardian.com/world/rss",
        "https://www.aljazeera.com/xml/rss/all.xml",
        "https://feeds.npr.org/1004/rss.xml",
    ], "WORLD", 7, None),
    ("U.S. & Politics", [
        "https://feeds.npr.org/1014/rss.xml",
        "https://feeds.npr.org/1003/rss.xml",
        "https://www.cbsnews.com/latest/rss/politics",
        "https://www.cbsnews.com/latest/rss/us",
        "https://www.theguardian.com/us-news/rss",
    ], "NATION", 7, None),
    ("Business & Economy", [
        "https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=100003114",
        "https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=20910258",
        "https://feeds.bbci.co.uk/news/business/rss.xml",
        "https://feeds.npr.org/1006/rss.xml",
    ], "BUSINESS", 6, None),
    ("Tech & Science", [
        "https://feeds.bbci.co.uk/news/technology/rss.xml",
        "https://feeds.arstechnica.com/arstechnica/index",
        "https://www.theverge.com/rss/index.xml",
        "https://feeds.bbci.co.uk/news/science_and_environment/rss.xml",
        "https://feeds.npr.org/1007/rss.xml",
    ], "TECHNOLOGY", 6, None),
    ("Random", [
        "https://rss.upi.com/news/odd_news.rss",
        "https://www.huffpost.com/section/weird-news/feed",
        "https://www.theguardian.com/lifeandstyle/rss",
    ], "SCIENCE", 5, 48),
]
# Sports: ESPN's own news API -- structured, dated, and every story has a photo.
FAVORITES = [  # (team key, kicker, espn sport path, team id, must-mention pattern)
    ("uk", "Kentucky Basketball", "basketball/mens-college-basketball", "96", r"\bkentucky\b|\bwildcats\b|mark pope"),
    ("nyg", "New York Giants", "football/nfl", "19", r"\bgiants\b"),
    ("usc", "USC Football", "football/college-football", "30", r"\busc\b|\btrojans\b|lincoln riley"),
]
GENERAL = [  # (sport key, espn sport path)
    ("nfl", "football/nfl"), ("mcbb", "basketball/mens-college-basketball"),
    ("cfb", "football/college-football"), ("nba", "basketball/nba"),
    ("golf", "golf/pga"), ("ufc", "mma/ufc"), ("tennis", "tennis/atp"),
]
SOURCE_NAMES = {
    "bbc": "BBC News", "theguardian": "The Guardian", "aljazeera": "Al Jazeera", "npr": "NPR",
    "cbsnews": "CBS News", "cnbc": "CNBC", "arstechnica": "Ars Technica", "theverge": "The Verge",
    "upi": "UPI", "huffpost": "HuffPost", "espn": "ESPN",
}
JUNK = re.compile(r"^(watch|live|listen|video|podcast|quiz|opinion|letters?|crossword|newsletter|"
                  r"the morning|morning brief|evening brief|today in|photos?:|in pictures|"
                  r"pictured|what we know)\b|\blive updates?\b|\bliveblog\b|^\W*$", re.I)
STOP = set("""the a an and or but of in on at to for with from by as is are was were be been this that
it its his her their our after before over under new says said will could would than into about""".split())


def get(url, timeout=12, max_bytes=2_000_000):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "*/*"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read(max_bytes), r.geturl()


def clean(text, n=None):
    t = html.unescape(re.sub(r"<[^>]+>", " ", text or ""))
    t = re.sub(r"\s+", " ", t).strip()
    t = re.sub(r"\s*(Continue reading\.*|Read more\.*|\[…\]|\[\.\.\.\])\s*$", "", t)
    if n and len(t) > n:
        t = t[:n].rsplit(" ", 1)[0].rstrip(",;:") + "…"
    return t


def source_of(url):
    m = re.search(r"https?://(?:[\w-]+\.)*?([\w-]+)\.(?:co\.uk|com|org|net|co)\b", url or "")
    key = m.group(1) if m else ""
    return SOURCE_NAMES.get(key, key.capitalize() if key else "")


def parse_date(s):
    if not s:
        return None
    s = s.strip()
    try:
        d = email.utils.parsedate_to_datetime(s)
    except (TypeError, ValueError):
        try:
            d = datetime.datetime.fromisoformat(s.replace("Z", "+00:00"))
        except ValueError:
            return None
    if d.tzinfo is None:
        d = d.replace(tzinfo=datetime.timezone.utc)
    return d


def local(tag):
    return tag.rsplit("}", 1)[-1]


def parse_feed(raw, feed_url):
    """RSS 2.0 or Atom -> [{title, desc, url, when, img, source}]"""
    out = []
    root = ET.fromstring(raw)
    nodes = [n for n in root.iter() if local(n.tag) in ("item", "entry")]
    for n in nodes:
        f = {"img": None}
        imgs = []
        for c in n:
            k = local(c.tag)
            if k == "title":
                f["title"] = clean(c.text)
            elif k in ("description", "summary") and not f.get("desc"):
                f["desc"] = c.text or ""
            elif k == "encoded" and not f.get("desc"):
                f["desc"] = c.text or ""
            elif k == "link":
                if c.get("rel") in (None, "alternate") and not f.get("url"):
                    f["url"] = (c.get("href") or c.text or "").strip() or None
            elif k in ("pubDate", "published", "updated", "date") and not f.get("when"):
                f["when"] = parse_date(c.text)
            elif k in ("thumbnail", "content") and c.get("url"):
                if (c.get("medium") or "image") == "image" or re.search(r"\.(jpe?g|png|webp)", c.get("url"), re.I):
                    imgs.append((int(c.get("width") or 0), c.get("url")))
            elif k == "content" and c.text and not f.get("desc"):
                f["desc"] = c.text
            elif k == "enclosure" and (c.get("type") or "").startswith("image"):
                imgs.append((int(c.get("width") or 0), c.get("url")))
            elif k == "group":
                for g in c:
                    if local(g.tag) in ("content", "thumbnail") and g.get("url"):
                        imgs.append((int(g.get("width") or 0), g.get("url")))
            elif k == "source" and c.text:
                f["source"] = clean(c.text)
        if imgs:
            f["img"] = max(imgs, key=lambda x: x[0])[1]
            # BBC only lists a 240px thumbnail; its image server has every width
            f["img"] = re.sub(r"(ichef\.bbci\.co\.uk/(?:ace/)?(?:standard|news))/\d+/", r"\1/976/", f["img"])
        if not f["img"] and f.get("desc"):
            m = re.search(r'<img[^>]+src="([^"]+)"', f["desc"])
            if m:
                f["img"] = html.unescape(m.group(1))
        if not f.get("title") or not f.get("url"):
            continue
        if "news.google.com" in feed_url:
            # Google News titles end in " - Outlet"; the description is only a link list
            m = re.match(r"(.*)\s+-\s+([^-]{2,40})$", f["title"])
            if m:
                f["title"], f["source"] = m.group(1).strip(), f.get("source") or m.group(2).strip()
            f["desc"] = ""
        f["desc"] = clean(f.get("desc"), 420)
        f.setdefault("source", source_of(f["url"]) or source_of(feed_url))
        out.append(f)
    return out


def espn_feed(path, team=None):
    raw, _ = get(ESPN.format(path, f"&team={team}" if team else ""))
    out = []
    for a in json.loads(raw).get("articles", []):
        if a.get("type") not in (None, "Story", "HeadlineNews", "Recap", "Preview", "Media"):
            continue
        url = ((a.get("links") or {}).get("web") or {}).get("href")
        imgs = [i for i in (a.get("images") or []) if i.get("url")]
        if not a.get("headline") or not url:
            continue
        img = imgs[0]["url"] if imgs else None
        if img and re.search(r"stitcher|applewatch|\.png(\?|$)", img, re.I):
            img = None  # ESPN's generated scoreboard tiles, not photos
        out.append({"title": clean(a["headline"]), "desc": clean(a.get("description"), 420), "url": url,
                    "when": parse_date(a.get("published") or a.get("lastModified")),
                    "img": img, "source": "ESPN",
                    "caption": clean((imgs[0].get("caption") if imgs else "") or "", 160)})
    return out


def words(t):
    return {w for w in re.findall(r"[a-z0-9]{3,}", (t or "").lower()) if w not in STOP}


def similar(a, b):
    wa, wb = words(a), words(b)
    return bool(wa and wb) and len(wa & wb) / max(1, min(len(wa), len(wb))) >= 0.6


def fresh(item, now, max_h):
    return item.get("when") is not None and now - datetime.timedelta(hours=max_h) <= item["when"] <= now + datetime.timedelta(hours=2)


def pick(pools, n, now, max_h, taken):
    """Round-robin across feeds (newest first in each) so no one outlet fills a section."""
    pools = [sorted([x for x in p if fresh(x, now, max_h) and not JUNK.search(x["title"])],
                    key=lambda x: x["when"], reverse=True) for p in pools]
    out = []
    while len(out) < n and any(pools):
        for p in pools:
            while p:
                x = p.pop(0)
                if any(similar(x["title"], t) for t in taken):
                    continue
                out.append(x)
                taken.append(x["title"])
                break
            if len(out) >= n:
                break
    return out


def page_meta(url):
    """og:image + og:description of the article (for items whose feed had no photo/summary)."""
    try:
        raw, final = get(url, timeout=10, max_bytes=500_000)
    except Exception:  # noqa: BLE001
        return {}
    page = raw.decode("utf-8", "replace")
    meta = {}
    for tag in re.findall(r"<meta[^>]+>", page, re.I):
        k = re.search(r'(?:property|name)\s*=\s*["\']([^"\']+)', tag, re.I)
        v = re.search(r'content\s*=\s*["\']([^"\']*)', tag, re.I)
        if k and v:
            meta.setdefault(k.group(1).lower(), html.unescape(v.group(1)))
    img = meta.get("og:image") or meta.get("twitter:image")
    if img and re.search(r"logo|favicon|placeholder|default|sprite", img, re.I):
        img = None
    return {"img": img, "desc": clean(meta.get("og:description") or meta.get("description"), 420),
            "url": final}


def to_item(x, extra=None):
    it = {"lead": x["title"], "body": x.get("desc") or "", "url": x["url"], "source": x.get("source") or "",
          "published": x["when"].isoformat() if x.get("when") else None}
    if x.get("img"):
        it["img"] = x["img"]
    if x.get("caption"):
        it["imgCaption"] = x["caption"]
    if x.get("desc2") and x["desc2"] != it["body"]:
        it["detail"] = (it["body"] + "\n\n" + x["desc2"]).strip()
    it.update(extra or {})
    return it


def fetch_all(urls):
    res = {}
    with cf.ThreadPoolExecutor(max_workers=8) as ex:
        futs = {ex.submit(get, u): u for u in urls}
        for f in cf.as_completed(futs):
            u = futs[f]
            try:
                res[u] = parse_feed(f.result()[0], u)
            except Exception as e:  # noqa: BLE001
                res[u] = []
                print(f"   feed failed: {u.split('/')[2]} ({type(e).__name__})", file=sys.stderr)
    return res


def build(now=None):
    now = now or datetime.datetime.now(datetime.timezone.utc)
    today = now.astimezone(CT)
    base_h = 72 if today.weekday() == 0 else 30
    feeds = fetch_all([u for s in SECTIONS for u in s[1]] + [GN.format(s[2]) for s in SECTIONS])
    taken, sections, stats = [], [], {}
    for title, urls, topic, n, max_h in SECTIONS:
        h = max_h or base_h
        got = pick([feeds.get(u, []) for u in urls], n, now, h, taken)
        if len(got) < 4:  # top up from Google News' own topic page (always current)
            got += pick([feeds.get(GN.format(topic), [])], n - len(got), now, h, taken)
        stats[title] = len(got)
        if len(got) >= 2:
            sections.append((title, got))

    # ---- sports ----
    sport_items = []
    jobs = [("fav", t) for t in FAVORITES] + [("gen", g) for g in GENERAL]
    with cf.ThreadPoolExecutor(max_workers=6) as ex:
        futs = {ex.submit(espn_feed, j[1][2], j[1][3]) if j[0] == "fav" else ex.submit(espn_feed, j[1][1]): j for j in jobs}
        results = {}
        for f in cf.as_completed(futs):
            try:
                results[futs[f]] = f.result()
            except Exception as e:  # noqa: BLE001
                results[futs[f]] = []
                print(f"   espn failed: {futs[f][1][0]} ({type(e).__name__})", file=sys.stderr)
    fav_h = max(base_h, 48)
    for team in FAVORITES:
        mine = [x for x in results.get(("fav", team), []) if re.search(team[4], x["title"] + " " + (x.get("desc") or ""), re.I)]
        for x in pick([mine], 2, now, fav_h, taken):
            sport_items.append(to_item(x, {"group": "Favorites", "team": team[0]}))
    gen = pick([results.get(("gen", g), []) for g in GENERAL], 6, now, base_h, taken)
    keys = {id(x): g[0] for g in GENERAL for x in results.get(("gen", g), [])}
    for x in gen:
        sport_items.append(to_item(x, {"group": "General", "sport": keys.get(id(x))}))
    stats["Sports"] = len(sport_items)

    # ---- fill missing photos / summaries from the articles themselves ----
    need = [x for _, got in sections for x in got
            if (not x.get("img") or len(x.get("desc") or "") < 80) and "news.google.com" not in x["url"]][:40]
    with cf.ThreadPoolExecutor(max_workers=8) as ex:
        for x, m in zip(need, ex.map(lambda x: page_meta(x["url"]), need)):
            if not x.get("img") and m.get("img"):
                x["img"] = m["img"]
            if m.get("desc"):
                if len(x.get("desc") or "") < 80:
                    x["desc"] = m["desc"]
                elif not similar(m["desc"], x["desc"]):
                    x["desc2"] = m["desc"]
            if m.get("url") and "news.google.com" in x["url"] and "news.google.com" not in m["url"]:
                x["url"], x["source"] = m["url"], x.get("source") or source_of(m["url"])

    out_sections = [{"title": t, "items": [to_item(x) for x in got]} for t, got in sections]
    if len(sport_items) >= 2:
        out_sections.insert(min(3, len(out_sections)), {"title": "Sports", "items": sport_items})
    lead_pool = [it for s in out_sections[:2] for it in s["items"]]
    head = lead_pool[0]["lead"] if lead_pool else "Today's news"
    sub = lead_pool[1]["lead"] if len(lead_pool) > 1 else ""
    srcs = sorted({it["source"] for s in out_sections for it in s["items"] if it.get("source")})
    edition = {"date": today.date().isoformat(),
               "dateline": today.strftime("%A, %B ") + str(today.day) + today.strftime(", %Y"),
               "headline": head, "subtitle": sub, "sections": out_sections,
               "sources": ", ".join(srcs), "built": now.isoformat(timespec="seconds"),
               "generator": "build_news.py (publisher feeds)"}
    return edition, stats


def update_manifest(repo):
    path = os.path.join(repo, "data", "manifest.json")
    try:
        m = json.load(open(path))
    except Exception:  # noqa: BLE001
        m = {}
    d = os.path.join(repo, "data", "news")
    m["news"] = sorted({fn[:10] for fn in os.listdir(d) if re.match(r"\d{4}-\d\d-\d\d\.json", fn)}, reverse=True)
    m["updated"] = datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds")
    json.dump(m, open(path, "w"), indent=1)


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    force, dry = "--force" in sys.argv, "--dry-run" in sys.argv
    if not args:
        print(__doc__)
        return
    pw = read_passphrase(args[0])
    repo = args[1] if len(args) > 1 else "."
    now = datetime.datetime.now(datetime.timezone.utc)
    date = now.astimezone(CT).date().isoformat()
    path = os.path.join(repo, "data", "news", f"{date}.json.enc")
    if os.path.exists(path) and not force:
        try:
            old = decrypt_json(json.load(open(path)), pw)
            built = datetime.datetime.fromisoformat(old.get("built", "2000-01-01T00:00:00+00:00"))
            if now - built < datetime.timedelta(hours=REBUILD_HOURS):
                print(f"news {date}: built {built:%H:%M}Z, still fresh")
                return
        except Exception:  # noqa: BLE001
            pass
    edition, stats = build(now)
    n = sum(len(s["items"]) for s in edition["sections"])
    summary = ", ".join(f"{k} {v}" for k, v in stats.items())
    if n < 8:
        print(f"news {date}: only {n} stories ({summary}); kept the previous edition")
        return
    if dry:
        print(json.dumps(edition, indent=1)[:4000])
        return
    os.makedirs(os.path.dirname(path), exist_ok=True)
    json.dump(encrypt_json(edition, pw), open(path, "w"))
    status = {"date": date, "built": edition["built"], "stories": n, "per_section": stats,
              "with_photo": sum(1 for s in edition["sections"] for it in s["items"] if it.get("img"))}
    json.dump(status, open(os.path.join(repo, "data", "news.status.json"), "w"), indent=1)
    update_manifest(repo)
    print(f"news {date}: {n} stories ({summary})")


if __name__ == "__main__":
    try:
        main()
    except Exception as e:  # noqa: BLE001
        print(f"news: failed ({type(e).__name__}: {e})", file=sys.stderr)
    sys.exit(0)
