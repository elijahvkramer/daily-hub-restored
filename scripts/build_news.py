#!/usr/bin/env python3
"""Build today's News edition (data/news/<date>.json.enc) from real publisher feeds.

Why (Dec 2026): the old edition was written by a Claude job on GitHub Actions. That job was
one of the reasons GitHub disabled the original repo, so it is gone. This replaces it with a
plain script that runs on Eli's Mac as a companion of refresh_calendar.py (the hourly job), so
it needs no GitHub Actions, no API key and no Claude run.

v3 (Dec 21, 2026) -- Eli: "a lot of really irrelevant news stories", and the Sports page had
lost his teams. What v2 did wrong, and what v3 does instead:
  * v2 took every story from broad, UK-centric feeds (Guardian lifestyle, BBC UK business)
    with no relevance test -- Lords reform, cricket schedules, recipes, "tell us what you're
    reading". v3 rebuilds the sections Eli's brief always had (Military & Conflict, Politics &
    Policy, Tech & AI, World, Random, Sports, plus Business & Markets for his job), every
    section has a topic test a story must pass, and a global blocklist drops UK domestic
    politics/royals, cricket/rugby/soccer, lifestyle/recipes/gift guides, entertainment, and
    graphic crime.
  * stories are ranked, not just newest-first: section topic hits, his portfolio holdings
    (read from data/holdings.json.enc) and his interests score higher.
  * one failed ESPN call at 7am left the whole day with zero Kentucky / Giants / USC stories.
    v3 retries every feed, falls back to Google News for each of his teams, and if a rebuild
    still comes back thinner than the edition it replaces, it keeps the earlier stories.
  * team stories must name the team in the HEADLINE ("Browns RB ruled out" was tagged Giants
    because a Giants mention sat in the summary). General sports skips odds, betting, fantasy,
    highlight reels and auto-written previews of random games, and is weighted to NFL and
    college football/basketball.
  * nothing published in the last two editions is repeated (the same Federer exhibition ran
    three days straight).

Standing rules it still enforces: every section carries several stories (never one, never
zero; a section that cannot reach 2 is dropped); no story older than its edition window (30h,
Mondays 72h), dated by the feeds themselves; real photos (feed image, else the article's
og:image; enrich_news.py fills the rest).

Rebuilds at most every REBUILD_HOURS, and always when the edition was built by an older
BUILDER_VERSION. Usage: python3 build_news.py <passphrase_file> [repo_dir] [--force] [--dry-run]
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
import time
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from zoneinfo import ZoneInfo

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from dh_crypto import decrypt_json, encrypt_json, read_passphrase  # noqa: E402

CT = ZoneInfo("America/Chicago")
REBUILD_HOURS = 2
BUILDER_VERSION = 4
UA = ("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36")
GN = "https://news.google.com/rss/search?q={}&hl=en-US&gl=US&ceid=US:en"
ESPN = "https://site.api.espn.com/apis/site/v2/sports/{}/news?limit=40{}"

# ---- relevance vocabulary ----
R = lambda p: re.compile(p, re.I)  # noqa: E731
MILITARY = R(r"\b(military|pentagon|hegseth|defen[cs]e (secretary|department|bill|budget|spending)|"
             r"troops?|soldiers?|army|navy|naval|air force|marines?|national guard|coast guard|"
             r"veterans?|\bVA\b|missiles?|drones?|air ?strikes?|strikes? on|warships?|carrier|"
             r"fighter jets?|f-35|submarines?|nuclear (weapon|test|program|deal)|ceasefire|truce|"
             r"war\b|wartime|invasion|nato|ukrain\w*|russia\w*|kremlin|putin|zelensky\w*|israel\w*|"
             r"gaza|hamas|hezbollah|iran\w*|houthis?|yemen|syria\w*|taiwan|north korea\w*|"
             r"venezuela\w*|cartels?|militants?|insurgen\w*|combat|deploy\w*|weapons?|arms (deal|sale))\b")
POLITICS = R(r"\b(trump|congress\w*|senat\w*|house (republicans|democrats|speaker|vote|passes|panel|"
             r"committee)|speaker|white house|supreme court|justices?|vance|governors?|lawmakers?|"
             r"legislat\w*|bills?\b|election\w*|midterms?|primar(y|ies)|ballot|democrat\w*|"
             r"republican\w*|gop|tariffs?|federal|administration|executive order|polic(y|ies)|"
             r"votes?|voters?|shutdown|budget|irs|tax(es)?|immigra\w*|deport\w*|border|cabinet|"
             r"nomin\w*|confirm\w*|impeach\w*|indict\w*|attorney general|doj|fbi|campaign)\b")
BUSINESS = R(r"\b(stocks?|markets?|wall street|dow|s&p|nasdaq|the fed\b|federal reserve|powell|"
             r"rate (cut|hike)s?|interest rates?|inflation|cpi|economy|economic|recession|earnings|"
             r"revenue|profit|ipo|bonds?|treasur(y|ies)|yields?|jobs report|unemployment|payrolls|"
             r"gdp|banks?|banking|crypto\w*|bitcoin|oil prices?|crude|opec|mergers?|acquisitions?|"
             r"deal|shares|investors?|401\(?k\)?|retire\w*|social security|medicare|mortgages?|"
             r"housing|home prices|consumer\w*|retail\w*|tariffs?|tax(es)?|billion|etfs?|funds?|"
             r"wealth|savings|annuit\w*|credit|debt|layoffs?|ceo)\b")
TECH = R(r"\b(ai|a\.i\.|artificial intelligence|openai|chatgpt|gpt-?\d|anthropic|claude|gemini|"
         r"deepmind|llms?|chatbots?|agents?|google|alphabet|apple|iphone|ipad|mac|microsoft|meta|"
         r"nvidia|tesla|spacex|starlink|musk|xai|grok|amazon|aws|intel|amd|tsmc|chips?|"
         r"semiconductor\w*|data cent\w*|robot\w*|humanoid|software|cyber\w*|hack\w*|"
         r"ransomware|breach|startups?|silicon valley|quantum|self-driving|robotaxi|autonomous|"
         r"smartphones?|tech|gadgets?|electric vehicles?|\bevs?\b|batter(y|ies)|satellites?)\b")
INTERESTS = R(r"\b(kentucky|tennessee|nashville|franklin|army reserve|financial advis\w*|"
              r"tesla|golf|masters|pga|wildcats)\b")
BLOCK = R(  # never wanted, in any section
    r"\b(starmer|rayner|reeves|sunak|badenoch|farage|reform uk|tory|tories|labour (party|mps?)|"
    r"no 10|downing street|westminster|whitehall|house of lords|lords reform|mps\b|holyrood|"
    r"stormont|senedd|nhs|ofsted|council tax|the king\b|king charles|buckingham|royal family|"
    r"prince (william|harry|andrew)|princess|meghan|kate middleton|"
    r"cricket|t20|ipl|test match|rugby|premier league|la liga|champions league|fa cup|"
    r"manchester (united|city)|arsenal|chelsea|liverpool fc|tottenham|"
    r"recipes?|cook(ing)? with|tart|bake[sd]?|horoscope|astrolog\w*|gift guide|stocking|"
    r"deals? (on|for)|% off|black friday|cyber monday|how to host|tips for|"
    r"tell us|letters?:|readers'|what (i|we) (ate|wore)|fashion|wedding (dress|planner)|"
    r"rape[sd]?|raping|rapist|sexual(ly)? assault\w*|groom(ing|ed) (children|girls|boys)|"
    r"paedophil\w*|pedophil\w*|child abuse|incest|dismember\w*|"
    r"kardashian|taylor swift|celebrity|red carpet|reality (tv|star)|love island)\b"
    r"|^(watch|live|listen|video|podcast|quiz|opinion|letters?|crossword|newsletter|"
    r"the morning|morning brief|evening brief|today in|photos?:|in pictures|pictured|"
    r"what we know)\b|\blive updates?\b|\bliveblog\b|\b\u2013 latest updates\b| live$|^\W*$")
ENTERTAINMENT = R(r"\b(movie|film|tv series|trailer|season \d|episode|box office|album|"
                  r"netflix series|streaming series|video game|gaming|xbox|playstation|nintendo|"
                  r"halo|warcraft|fortnite|marvel|star wars|oscar|grammy|emmy)\b")

FEEDS = {  # short names used in SECTIONS below
    "bbc_world": "https://feeds.bbci.co.uk/news/world/rss.xml",
    "bbc_us": "https://feeds.bbci.co.uk/news/world/us_and_canada/rss.xml",
    "bbc_tech": "https://feeds.bbci.co.uk/news/technology/rss.xml",
    "bbc_sci": "https://feeds.bbci.co.uk/news/science_and_environment/rss.xml",
    "aljazeera": "https://www.aljazeera.com/xml/rss/all.xml",
    "npr_world": "https://feeds.npr.org/1004/rss.xml",
    "npr_news": "https://feeds.npr.org/1001/rss.xml",
    "npr_pol": "https://feeds.npr.org/1014/rss.xml",
    "npr_biz": "https://feeds.npr.org/1006/rss.xml",
    "npr_tech": "https://feeds.npr.org/1019/rss.xml",
    "npr_sci": "https://feeds.npr.org/1007/rss.xml",
    "cbs_world": "https://www.cbsnews.com/latest/rss/world",
    "cbs_pol": "https://www.cbsnews.com/latest/rss/politics",
    "cbs_us": "https://www.cbsnews.com/latest/rss/us",
    "cbs_tech": "https://www.cbsnews.com/latest/rss/technology",
    "fox_world": "https://moxie.foxnews.com/google-publisher/world.xml",
    "fox_pol": "https://moxie.foxnews.com/google-publisher/politics.xml",
    "fox_us": "https://moxie.foxnews.com/google-publisher/us.xml",
    "fox_tech": "https://moxie.foxnews.com/google-publisher/tech.xml",
    "defensenews": "https://www.defensenews.com/arc/outboundfeeds/rss/?outputType=xml",
    "militarytimes": "https://www.militarytimes.com/arc/outboundfeeds/rss/?outputType=xml",
    "breakingdefense": "https://breakingdefense.com/feed/",
    "taskpurpose": "https://taskandpurpose.com/feed/",
    "thehill": "https://thehill.com/homenews/feed/",
    "cnbc_top": "https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=100003114",
    "cnbc_econ": "https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=20910258",
    "cnbc_fin": "https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=10000664",
    "cnbc_invest": "https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=15839069",
    "cnbc_tech": "https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=19854910",
    "marketwatch": "https://feeds.content.dowjones.io/public/rss/mw_topstories",
    "ars": "https://feeds.arstechnica.com/arstechnica/index",
    "verge": "https://www.theverge.com/rss/index.xml",
    "techcrunch": "https://techcrunch.com/feed/",
    "mittr": "https://www.technologyreview.com/feed/",
    "upi_odd": "https://rss.upi.com/news/odd_news.rss",
    "smithsonian": "https://www.smithsonianmag.com/rss/latest_articles/",
    "livescience": "https://www.livescience.com/feeds.xml",
    "space": "https://www.space.com/feeds.xml",
}

# Sections in page order. need: a story must hit this vocabulary (title, or title+summary for
# feeds dedicated to the topic). avoid: extra per-section blocklist. gn: Google News search
# used only to top up a thin section.
SECTIONS = [
    {"title": "Military & Conflict", "n": 6, "need": MILITARY,
     "own": ["defensenews", "militarytimes", "breakingdefense", "taskpurpose"],
     "general": ["npr_world", "cbs_world", "fox_world", "bbc_world", "aljazeera", "fox_us", "npr_news"],
     "gn": "pentagon OR troops OR military OR airstrike OR ceasefire when:1d"},
    {"title": "Politics & Policy", "n": 6, "need": POLITICS, "avoid": ENTERTAINMENT,
     "own": ["npr_pol", "cbs_pol", "fox_pol", "thehill"],
     "general": ["npr_news", "cbs_us", "bbc_us"],
     "gn": "congress OR \"white house\" OR \"supreme court\" when:1d"},
    {"title": "Business & Markets", "n": 6, "need": BUSINESS,
     "own": ["cnbc_top", "cnbc_econ", "cnbc_fin", "cnbc_invest", "marketwatch"],
     "general": ["npr_biz"],
     "gn": "stocks OR \"federal reserve\" OR economy when:1d"},
    {"title": "Tech & AI", "n": 6, "need": TECH, "avoid": ENTERTAINMENT,
     "own": ["techcrunch", "mittr", "ars", "verge", "cnbc_tech", "bbc_tech", "npr_tech", "cbs_tech", "fox_tech"],
     "general": [],
     "gn": "\"artificial intelligence\" OR OpenAI OR Nvidia when:1d"},
    {"title": "World", "n": 5, "need": None,
     "own": ["bbc_world", "npr_world", "cbs_world", "aljazeera", "fox_world"],
     "general": [],
     "gn": None},
    # Sports is inserted here (see build)
    {"title": "Random", "n": 5, "need": None, "avoid": R(r"\b(trump|congress|senate|election|killed|dead|"
                                                         r"death|shooting|murder|war\b|ukraine|gaza|trailers?|"
                                                         r"teaser|movie|film|tv series|\(video\)|photo of the day)\b"),
     "own": ["upi_odd", "smithsonian", "livescience", "space", "npr_sci", "bbc_sci"],
     "general": [], "max_h": 48, "gn": None},
]
SPORTS_AT = 5  # index Sports takes in the page order (after World, before Random)

# Sports: ESPN's own news API -- structured, dated, and nearly every story has a photo.
FAVORITES = [  # (team key, kicker, espn sport path, team id, HEADLINE must name the team, Google News query)
    ("uk", "Kentucky Basketball", "basketball/mens-college-basketball", "96",
     R(r"\bkentucky\b|\bwildcats\b|\buk\b|mark pope|rupp arena"), R(r"football|stoops|bowl\b|quarterback"),
     '"Kentucky" basketball (Wildcats OR "Mark Pope") when:2d'),
    ("nyg", "New York Giants", "football/nfl", "19",
     R(r"\bgiants\b|\bnyg\b|brian daboll|metlife"), R(r"\bsan francisco\b|\bsf giants\b|\bmlb\b|baseball"),
     '"New York Giants" when:2d'),
    ("usc", "USC Football", "football/college-football", "30",
     R(r"\busc\b|\btrojans\b|lincoln riley"), R(r"basketball|women's"),
     '"USC Trojans" football when:2d'),
]
GENERAL = [  # (sport key, espn sport path, max stories) -- weighted to what Eli watches
    ("nfl", "football/nfl", 3), ("cfb", "football/college-football", 2),
    ("mcbb", "basketball/mens-college-basketball", 2), ("nba", "basketball/nba", 1),
    ("golf", "golf/pga", 1), ("ufc", "mma/ufc", 1), ("tennis", "tennis/atp", 1),
]
GENERAL_N = 7
SPORTS_JUNK = R(r"\b(odds|betting|bets?\b|best bets|picks|predictions?|props?|parlays?|dfs|fantasy|"
                r"inactives|sleepers|start 'em|waiver|highlights?|highlight reel|best plays|top plays|power rankings? quiz|"
                r"stephen a\.?|first take|get up|pat mcafee|how to watch|where to watch|tv schedule|"
                r"livestream|stream)\b")
SOURCE_NAMES = {
    "bbc": "BBC News", "theguardian": "The Guardian", "aljazeera": "Al Jazeera", "npr": "NPR",
    "cbsnews": "CBS News", "cnbc": "CNBC", "arstechnica": "Ars Technica", "theverge": "The Verge",
    "upi": "UPI", "espn": "ESPN", "foxnews": "Fox News", "defensenews": "Defense News",
    "militarytimes": "Military Times", "breakingdefense": "Breaking Defense",
    "taskandpurpose": "Task & Purpose", "thehill": "The Hill", "dowjones": "MarketWatch",
    "marketwatch": "MarketWatch", "techcrunch": "TechCrunch", "technologyreview": "MIT Technology Review",
    "smithsonianmag": "Smithsonian", "livescience": "Live Science", "space": "Space.com",
}
STOP = set("""the a an and or but of in on at to for with from by as is are was were be been this that
it its his her their our after before over under new says said will could would than into about""".split())


def get(url, timeout=15, max_bytes=4_000_000, tries=3):
    """Fetch with retries: one dropped ESPN call once cost a whole day of team stories."""
    last = None
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "*/*"})
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return r.read(max_bytes), r.geturl()
        except Exception as e:  # noqa: BLE001
            last = e
            code = getattr(e, "code", None)
            if code and 400 <= code < 500 and code != 429:
                break  # a missing feed stays missing; don't burn the job's time on it
            if i < tries - 1:
                time.sleep(1.5 * (i + 1))
    raise last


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
            elif k == "source" and c.text and not re.match(r"\s*https?://", c.text):
                f["source"] = clean(c.text)
        if imgs:
            f["img"] = max(imgs, key=lambda x: x[0])[1]
            # BBC only lists a 240px thumbnail; its image server has every width
            f["img"] = re.sub(r"(ichef\.bbci\.co\.uk/(?:ace/)?(?:standard|news))/\d+/", r"\1/976/", f["img"])
            # Live Science / Space.com list a 320px thumbnail; their CDN serves any width
            f["img"] = re.sub(r"(futurecdn\.net/[\w-]+?)-\d{3,4}-\d{2}(\.\w+)$", r"\1-1200-80\2", f["img"])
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
        kind = a.get("type")
        if kind not in (None, "Story", "HeadlineNews", "Recap", "Preview", "Media"):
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
                    "img": img, "source": "ESPN", "kind": kind or "Story",
                    "caption": clean((imgs[0].get("caption") if imgs else "") or "", 160)})
    return out


def words(t):
    return {w for w in re.findall(r"[a-z0-9]{3,}", (t or "").lower()) if w not in STOP}


def similar(a, b):
    wa, wb = words(a), words(b)
    return bool(wa and wb) and len(wa & wb) / max(1, min(len(wa), len(wb))) >= 0.6


def fresh(item, now, max_h):
    return item.get("when") is not None and now - datetime.timedelta(hours=max_h) <= item["when"] <= now + datetime.timedelta(hours=2)


def blocked(x, avoid=None):
    t = x["title"]
    if BLOCK.search(t) or (avoid is not None and avoid.search(t)):
        return True
    # a blocked word in the summary only counts for the worst of the list (crime, UK politics)
    return bool(re.search(r"\b(rape[sd]?|sexual(ly)? assault\w*|starmer|downing street|westminster|"
                          r"house of lords|cricket|premier league)\b", x.get("desc") or "", re.I))


def relevance(x, need=None, boost=None):
    """Higher = more Eli. Title hits count double; holdings / interests add a bonus."""
    t, d = x["title"], x.get("desc") or ""
    sc = 0.0
    if need is not None:
        sc += 2 * len(need.findall(t)) + 0.5 * len(need.findall(d))
    if boost is not None:
        sc += 3 * len(boost.findall(t)) + 1 * len(boost.findall(d))
    sc += 1.5 * len(INTERESTS.findall(t))
    if x.get("img"):
        sc += 0.5
    return sc


def pick(pools, n, now, max_h, taken, need=None, avoid=None, boost=None, strict=None, seen=()):
    """Rank each pool by relevance then recency, and take round-robin across pools so no one
    outlet fills a section. `strict` pools must hit `need` in the title; the others (topic
    feeds) may hit it in the summary. `seen` holds titles/urls published in recent editions."""
    strict = strict or [False] * len(pools)
    ranked = []
    for p, st in zip(pools, strict):
        ok = []
        for x in p:
            if not fresh(x, now, max_h) or blocked(x, avoid):
                continue
            if need is not None:
                hay = x["title"] if st else x["title"] + " " + (x.get("desc") or "")
                if not need.search(hay):
                    continue
            if x["url"] in seen or any(similar(x["title"], t) for t in seen if not t.startswith("http")):
                continue
            ok.append(x)
        ok.sort(key=lambda x: (relevance(x, need, boost), x["when"]), reverse=True)
        ranked.append(ok)
    out = []
    while len(out) < n and any(ranked):
        for p in ranked:
            while p:
                x = p.pop(0)
                if any(similar(x["title"], t) for t in taken) or any(x["url"] == o["url"] for o in out):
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
        raw, final = get(url, timeout=10, max_bytes=500_000, tries=1)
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


def holdings_pattern(repo, pw):
    """Eli's own positions (ticker + company name) so stories about them rank first."""
    try:
        h = decrypt_json(json.load(open(os.path.join(repo, "data", "holdings.json.enc"))), pw)
    except Exception:  # noqa: BLE001
        return None
    terms = set()
    for p in h.get("positions", []):
        if p.get("type") == "cash":
            continue
        tk = (p.get("ticker") or "").upper()
        if tk and len(tk) >= 3 and tk not in ("SPY", "BAI"):
            terms.add(re.escape(tk))
        name = re.sub(r"\b(inc|corp|corporation|co|ltd|plc|class [a-z]|common stock|etf|fund|"
                      r"holdings?|group|the|ishares|platforms|technologies)\b\.?", "", p.get("name") or "", flags=re.I)
        name = re.sub(r"[^\w\s&-]", " ", name).strip()
        first = name.split()[0] if name.split() else ""
        if len(first) >= 4:
            terms.add(re.escape(first))
    return re.compile(r"\b(" + "|".join(sorted(terms)) + r")\b", re.I) if terms else None


def recent_seen(repo, pw, today, days=2):
    """Titles and urls from the last `days` editions before today, so nothing repeats."""
    seen = []
    for k in range(1, days + 1):
        d = (today - datetime.timedelta(days=k)).isoformat()
        try:
            old = decrypt_json(json.load(open(os.path.join(repo, "data", "news", f"{d}.json.enc"))), pw)
        except Exception:  # noqa: BLE001
            continue
        for s in old.get("sections", []):
            for it in s.get("items", []):
                seen += [it.get("lead") or "", it.get("url") or ""]
    return [t for t in seen if t]


def build(now=None, repo=".", pw=None):
    now = now or datetime.datetime.now(datetime.timezone.utc)
    today = now.astimezone(CT)
    base_h = 72 if today.weekday() == 0 else 30
    boost = holdings_pattern(repo, pw) if pw else None
    seen = recent_seen(repo, pw, today.date()) if pw else []
    urls = {FEEDS[k] for sec in SECTIONS for k in sec["own"] + sec["general"]}
    urls |= {GN.format(urllib.parse.quote(sec["gn"])) for sec in SECTIONS if sec.get("gn")}
    feeds = fetch_all(sorted(urls))
    taken, sections, stats = [], [], {}
    for sec in SECTIONS:
        h = sec.get("max_h") or base_h
        pools = [feeds.get(FEEDS[k], []) for k in sec["own"]] + [feeds.get(FEEDS[k], []) for k in sec["general"]]
        strict = [False] * len(sec["own"]) + [True] * len(sec["general"])
        got = pick(pools, sec["n"], now, h, taken, sec["need"], sec.get("avoid"),
                   boost if sec["title"] in ("Business & Markets", "Tech & AI") else None, strict, seen)
        if len(got) < 4 and sec.get("gn"):  # top up from a targeted Google News search
            got += pick([feeds.get(GN.format(urllib.parse.quote(sec["gn"])), [])], sec["n"] - len(got),
                        now, h, taken, sec["need"], sec.get("avoid"), None, [True], seen)
        stats[sec["title"]] = len(got)
        if len(got) >= 2:
            sections.append((sec["title"], got))

    # ---- sports ----
    sport_items = []
    jobs = [("fav", t[0], t[2], t[3]) for t in FAVORITES] + [("gen", g[0], g[1], None) for g in GENERAL]
    gn_jobs = {t[0]: GN.format(urllib.parse.quote(t[6])) for t in FAVORITES}
    results = {}
    with cf.ThreadPoolExecutor(max_workers=4) as ex:
        futs = {ex.submit(espn_feed, j[2], j[3]): j for j in jobs}
        for f in cf.as_completed(futs):
            try:
                results[futs[f][:2]] = f.result()
            except Exception as e:  # noqa: BLE001
                results[futs[f][:2]] = []
                print(f"   espn failed: {futs[f][1]} ({type(e).__name__})", file=sys.stderr)
    fav_h = max(base_h, 48)
    for key, kicker, _p, _id, must, never, _q in FAVORITES:
        mine = [x for x in results.get(("fav", key), [])
                if must.search(x["title"]) and not never.search(x["title"]) and not SPORTS_JUNK.search(x["title"])
                and x["kind"] != "Media"]
        got = pick([mine], 2, now, fav_h, taken, seen=seen)
        if len(got) < 2:  # ESPN thin or down: Google News for this team
            try:
                gnx = [x for x in parse_feed(get(gn_jobs[key])[0], gn_jobs[key])
                       if must.search(x["title"]) and not never.search(x["title"])
                       and not SPORTS_JUNK.search(x["title"])]
            except Exception as e:  # noqa: BLE001
                gnx = []
                print(f"   google news failed: {key} ({type(e).__name__})", file=sys.stderr)
            got += pick([gnx], 2 - len(got), now, fav_h, taken, seen=seen)
        for x in got:
            sport_items.append(to_item(x, {"group": "Favorites", "team": key, "kicker": kicker}))
    gen_pools, caps = [], {}
    for key, _p, cap in GENERAL:
        pool = [x for x in results.get(("gen", key), [])
                if x["kind"] in ("Story", "HeadlineNews") and not SPORTS_JUNK.search(x["title"])]
        for x in pool:
            x["sport"] = key
        gen_pools.append(pool)
        caps[key] = cap
    gen, count = [], {}
    for x in pick(gen_pools, GENERAL_N * 3, now, base_h, taken, seen=seen):
        if count.get(x["sport"], 0) < caps[x["sport"]] and len(gen) < GENERAL_N:
            gen.append(x)
            count[x["sport"]] = count.get(x["sport"], 0) + 1
    for x in gen:
        sport_items.append(to_item(x, {"group": "General", "sport": x["sport"]}))
    stats["Sports"] = len(sport_items)
    stats["Sports: my teams"] = sum(1 for it in sport_items if it["group"] == "Favorites")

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

    out_sections = [{"title": t, "items": [to_item(x) for x in got]} for t, got in sections]
    if len(sport_items) >= 2:
        at = next((i for i, s in enumerate(out_sections) if s["title"] == "Random"), len(out_sections))
        out_sections.insert(at, {"title": "Sports", "items": sport_items})
    lead_pool = [it for s in out_sections[:2] for it in s["items"]]
    head = lead_pool[0]["lead"] if lead_pool else "Today's news"
    sub = lead_pool[1]["lead"] if len(lead_pool) > 1 else ""
    srcs = sorted({it["source"] for s in out_sections for it in s["items"] if it.get("source")})
    edition = {"date": today.date().isoformat(),
               "dateline": today.strftime("%A, %B ") + str(today.day) + today.strftime(", %Y"),
               "eyebrow": "Weekend Roundup" if today.weekday() == 0 else "Daily Briefing",
               "headline": head, "subtitle": sub, "sections": out_sections,
               "sources": ", ".join(srcs), "built": now.isoformat(timespec="seconds"),
               "generator": "build_news.py (publisher feeds)", "builderVersion": BUILDER_VERSION}
    return edition, stats


def keep_earlier(edition, old):
    """A rebuild must never make the day worse: if a section (or his teams) came back thinner
    than in the edition it replaces -- a feed was down -- keep the earlier stories."""
    if not old or old.get("builderVersion") != BUILDER_VERSION:
        return
    olds = {s["title"]: s for s in old.get("sections", [])}
    news = {s["title"]: s for s in edition["sections"]}
    for title, s in olds.items():
        if title not in news:
            edition["sections"].append(s)
            continue
        if title == "Sports":
            fav_new = [i for i in news[title]["items"] if i.get("group") == "Favorites"]
            fav_old = [i for i in s["items"] if i.get("group") == "Favorites"]
            if len(fav_new) < len(fav_old):
                gen = [i for i in news[title]["items"] if i.get("group") != "Favorites"]
                news[title]["items"] = fav_old + gen
        elif len(news[title]["items"]) < min(4, len(s["items"])):
            news[title]["items"] = s["items"]
    order = [x["title"] for x in SECTIONS]
    order.insert(SPORTS_AT, "Sports")
    edition["sections"].sort(key=lambda s: order.index(s["title"]) if s["title"] in order else 99)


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
    old = None
    if os.path.exists(path):
        try:
            old = decrypt_json(json.load(open(path)), pw)
        except Exception:  # noqa: BLE001
            old = None
    if old and not force and old.get("builderVersion") == BUILDER_VERSION:
        built = datetime.datetime.fromisoformat(old.get("built", "2000-01-01T00:00:00+00:00"))
        if now - built < datetime.timedelta(hours=REBUILD_HOURS):
            print(f"news {date}: built {built:%H:%M}Z, still fresh")
            return
    edition, stats = build(now, repo, pw)
    keep_earlier(edition, old)
    n = sum(len(s["items"]) for s in edition["sections"])
    summary = ", ".join(f"{k} {v}" for k, v in stats.items())
    if n < 8:
        print(f"news {date}: only {n} stories ({summary}); kept the previous edition")
        return
    if dry:
        for s in edition["sections"]:
            print(f"\n== {s['title']} ({len(s['items'])})")
            for it in s["items"]:
                tag = f"[{it.get('group')}/{it.get('team') or it.get('sport')}] " if it.get("group") else ""
                print(f"  - {tag}{it['lead']}  ({it.get('source')}{', photo' if it.get('img') else ''})")
        print("\n" + summary)
        return
    os.makedirs(os.path.dirname(path), exist_ok=True)
    json.dump(encrypt_json(edition, pw), open(path, "w"))
    status = {"date": date, "built": edition["built"], "builderVersion": BUILDER_VERSION, "stories": n,
              "per_section": stats,
              "with_photo": sum(1 for s in edition["sections"] for it in s["items"] if it.get("img"))}
    json.dump(status, open(os.path.join(repo, "data", "news.build.json"), "w"), indent=1)
    update_manifest(repo)
    print(f"news {date}: {n} stories ({summary})")


if __name__ == "__main__":
    try:
        main()
    except Exception as e:  # noqa: BLE001
        print(f"news: failed ({type(e).__name__}: {e})", file=sys.stderr)
    sys.exit(0)
