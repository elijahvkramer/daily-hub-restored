"""Make the Claude-artifact copy of the Daily Hub from this repo (Dec 2026). See docs/ARTIFACT.md.
   python3 scripts/artifact_build.py <outdir>
Copies the site files, leaves out what an artifact can't use (service worker, server scripts, key files, the three
NYT game logos), and patches index.html: artifact/net.js first in <head> (outside requests and Claude), an import map
for three.js (Health's 3D body), and the Firebase imports pointed at artifact/fire.js (the artifact's database).
Then publish <outdir> with publish_files (slug in docs/ARTIFACT.md)."""
import os, re, shutil, subprocess, sys

SKIP_DIRS = {"scripts", "docs", ".git", ".github", "data/todo-queue"}
SKIP_FILES = {"sw.js", "manifest.webmanifest", "icon-wordle.png", "icon-strands.png", "icon-connections.png",
              "AUDIT.md", "RECOVERY.md", ".gitignore", ".nojekyll", "health/body3d.js"}


def main(out):
    repo = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    files = subprocess.check_output(["git", "ls-files"], cwd=repo, text=True).split()
    if os.path.exists(out): shutil.rmtree(out)
    for f in files:
        if f in SKIP_FILES or f.endswith((".pem", ".key")) or any(f == d or f.startswith(d + "/") for d in SKIP_DIRS): continue
        os.makedirs(os.path.join(out, os.path.dirname(f)), exist_ok=True)
        shutil.copy2(os.path.join(repo, f), os.path.join(out, f))
    shutil.copy2(os.path.join(repo, "health/body3d.src.js"), os.path.join(out, "health/body3d.js"))
    p = os.path.join(out, "index.html"); s = open(p, encoding="utf-8").read()
    def rep(a, b):
        nonlocal s
        if a not in s: raise SystemExit("index.html changed shape near: " + a[:70])
        s = s.replace(a, b, 1)
    rep('<head>\n<meta charset="UTF-8">\n', '<head>\n<meta charset="UTF-8">\n<script src="artifact/net.js"></script>\n'
        '<script type="importmap">{"imports":{"three":"https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js",'
        '"three/addons/":"https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/"}}</script>\n')
    if 'name="claude:search"' not in s:
        s = re.sub(r'(<title>[^<]*</title>)', r'\1\n<meta name="claude:search" content="A personal daily dashboard with tabs for today, reminders, news, budget, health, games, markets and weather. It shows a calendar-style day view, live quotes and forecasts, and private trackers that sync across devices. Similar to a home-screen start page or personal command center.">', s, count=1)
    for mod, name in (("firebase-app", "A"), ("firebase-auth", "AU"), ("firebase-firestore", "F")):
        rep('import(`https://www.gstatic.com/firebasejs/${FB_V}/' + mod + '.js`)', f'import("./artifact/fire.js").then(m => m.{name})')
    rep('if("serviceWorker" in navigator){', 'if(false && "serviceWorker" in navigator){')
    for nm in ("icon-wordle.png", "icon-connections.png", "icon-strands.png"):
        s = s.replace(', logo:"%s" }' % nm, ' }')
    s = re.sub(r'<link rel="apple-touch-startup-image"[^>]*>\n', '', s)
    open(p, "w", encoding="utf-8").write(s)
    print("built", out, sum(len(fs) for _, _, fs in os.walk(out)), "files")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "artifact-build")
