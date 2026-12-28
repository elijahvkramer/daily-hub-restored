#!/usr/bin/env python3
"""Real photos for the Daily Hub's news stories. See docs/PHOTO-JOB.md.

The artifact blocks every outside image, so a story has a photo only if the picture itself is stored in the
artifact's database as a data: URL. This downloads each story's own share photo, shrinks it, and writes one
small database document per photo. It needs a cloud environment with open ("Full") network access.

  python3 scripts/story_photos.py <urls file, one story link per line> <outdir>

Writes <outdir>/news_photo_NN.json (the data of document todos/hub/f/files~news_photo_NN) and
<outdir>/writes.json listing them. Exit 2 = the network refused the downloads.
"""
import base64, datetime, html, io, json, os, re, sys
from urllib.parse import urljoin

MAX_PHOTOS, PHOTO_W, MAX_CHARS = 30, 640, 170_000       # one document per photo, kept under the chunk size
NOT_A_PHOTO = re.compile(r"logo|favicon|placeholder|default[-_.]|sprite", re.I)


class Blocked(Exception):
    pass


def https(u):
    return isinstance(u, str) and u.startswith("https://") and len(u) < 1000 and " " not in u


def download(url, limit=6_000_000):
    import requests
    try:
        with requests.get(url, timeout=12, stream=True,
                          headers={"User-Agent": "Mozilla/5.0 (compatible; DailyHubNews/1.0)"}) as r:
            r.raise_for_status()
            got = b""
            for chunk in r.iter_content(65536):
                got += chunk
                if len(got) > limit: raise ValueError("too large")
            return got
    except requests.exceptions.ProxyError as e:
        raise Blocked(str(e)) from e


def page_image(url, get):
    """The article's own share photo (og:image / twitter:image)."""
    text = get(url).decode("utf-8", "replace")
    for name in ("og:image", "twitter:image"):
        for tag in re.findall(r"<meta\b[^>]*>", text, re.I):
            if re.search(r"""(?:property|name)\s*=\s*["']""" + name + r"""["']""", tag, re.I):
                c = re.search(r"""content\s*=\s*["']([^"']+)["']""", tag, re.I)
                if c: return urljoin(url, html.unescape(c.group(1)))
    return None


def shrink(raw):
    from PIL import Image
    im = Image.open(io.BytesIO(raw))
    if im.width < 300 or im.height < 150: return None
    im = im.convert("RGB")
    im.thumbnail((PHOTO_W, PHOTO_W))
    for quality in (55, 45, 30):
        out = io.BytesIO()
        im.save(out, "JPEG", quality=quality, optimize=True, progressive=True)
        data = "data:image/jpeg;base64," + base64.b64encode(out.getvalue()).decode()
        if len(data) <= MAX_CHARS: return data
    return None


def photos_for(urls, get=download):
    """[(story url, data: URL)], and whether the network refused every try."""
    done, refused = [], 0
    for url in urls:
        if len(done) >= MAX_PHOTOS or (refused >= 3 and not done): break
        try:
            src = page_image(url, get)
            if not src or not https(src) or NOT_A_PHOTO.search(src): continue
            data = shrink(get(src))
            if data: done.append((url, data))
        except Blocked:
            refused += 1
        except Exception:  # noqa: BLE001   one bad picture never stops the rest
            pass
    return done, bool(refused) and not done


def write(photos, outdir):
    os.makedirs(outdir, exist_ok=True)
    now = datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds")
    files = []
    for i, (url, img) in enumerate(photos):
        fn = os.path.abspath(os.path.join(outdir, f"news_photo_{i:02d}.json"))
        env = json.dumps({"url": url, "img": img}, separators=(",", ":"))
        with open(fn, "w") as fh:
            json.dump({"v": {"at": now, "env": env}}, fh, separators=(",", ":"))
        files.append({"op": "set", "path": f"todos/hub/f/files~news_photo_{i:02d}", "file_path": fn})
    with open(os.path.join(outdir, "writes.json"), "w") as fh:
        json.dump({"files": files}, fh, indent=1)
    return files


def main(a):
    if len(a) != 2:
        print(__doc__); return 1
    urls = [u.strip() for u in open(a[0]) if https(u.strip())]
    photos, blocked = photos_for(urls)
    files = write(photos, a[1])
    print(f"photos: {len(photos)} of {len(urls)} stories" + (" (network refused the downloads)" if blocked else ""))
    print(f"{len(files)} docs to write -> {a[1]}/writes.json")
    return 2 if blocked else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
