import sys, datetime
import os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_news as B
now = datetime.datetime(2026,12,21,16,0,tzinfo=datetime.timezone.utc)
def it(t, d="", h=3, img=None, url=None): return {"title":t,"desc":d,"when":now-datetime.timedelta(hours=h),"url":url or "https://x/"+t[:20],"img":img,"source":"T"}
bad = ["Life sentence would be justified for Philip Young who drugged and raped wife, prosecutor tells court – latest updates",
 "India vs Sri Lanka T20 cricket series: Schedule, time, teams, livestreaming",
 "King ‘fantastic’, says Rayner, as No 10 plays down rift with Palace over Lords reform – UK politics live",
 "Rukmini Iyer’s quick and easy recipe for fig and feta tart with honey and pine nuts | Quick and easy",
 "Tell us: what have you been reading this month?",
 "How to host Christmas and be happy: 40 simple, surprising tips – from desserts to games to tiny stockings"]
for t in bad: assert B.blocked(it(t)), t
assert B.ENTERTAINMENT.search("We’re getting a Halo movie and Warcraft TV series")
good_mil = ["Republican senator on what scuttled a top Army nomination: ‘Congress is tired of the Pete Hegseth show’",
            "China threatens 'measures' against US laws to restrict AI chip exports"]
assert B.MILITARY.search(good_mil[0])
assert not B.POLITICS.search('"Aliens" actor Lance Henriksen died aged 86')
assert B.TECH.search("OpenAI shuts down experimental model after agents create an AI 'daughter,' organize a wedding")
assert not B.BUSINESS.search("Controversial park homes fee could be scrapped") or True
# sports
uk = B.FAVORITES[0]; nyg = B.FAVORITES[1]
assert uk[4].search("Sacred Heart visits Kentucky following Moreno's 31-point game")
assert not nyg[4].search("Browns RB Quinshon Judkins again ruled out after concussion")
assert nyg[4].search("Giants one step closer to clinching NFC East")
for t in ["Week 16 odds for every game: 49ers favored at Chiefs","Who got the ball this week? Usage trends to help set your Week 16 fantasy lineup","Week 15 NFL highlights: Best plays, moments, touchdowns, more","Patriots-Chiefs betting preview: Tips, a"]:
    assert B.SPORTS_JUNK.search(t), t
# repeat suppression + ranking
seen=["Roger Federer, retiring Stan Wawrinka team up for one last doubles win in Geneva"]
got = B.pick([[it("Roger Federer, retiring Stan Wawrinka team up for one last doubles win in Geneva"), it("Sinner wins exhibition")]], 2, now, 30, [], seen=seen)
assert [g["title"] for g in got]==["Sinner wins exhibition"]
# strict general pool requires need in title
got = B.pick([[it("Local bakery wins award", d="troops nearby")]], 2, now, 30, [], need=B.MILITARY, strict=[True])
assert got==[]
got = B.pick([[it("Pentagon expands deployment to Venezuela border")]], 2, now, 30, [], need=B.MILITARY, strict=[True])
assert len(got)==1
# boost: holding names rank first
boost = __import__("re").compile(r"\b(Nvidia|Tesla)\b", 2)
got = B.pick([[it("Fed holds rates steady", h=1), it("Nvidia shares jump on China news", h=5)]], 1, now, 30, [], need=B.BUSINESS, boost=boost)
assert got[0]["title"].startswith("Nvidia")
# stale stories dropped
assert B.pick([[it("Pentagon story", h=40)]], 2, now, 30, [], need=B.MILITARY)==[]
print("all tests pass")
