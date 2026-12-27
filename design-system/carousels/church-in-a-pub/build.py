#!/usr/bin/env python3
"""Render the 'church in a pub' carousel: 8 PNGs, a review sheet and a zip. Needs Chrome and Pillow."""
import pathlib, subprocess, tempfile, zipfile
from concurrent.futures import ThreadPoolExecutor
from PIL import Image

work = pathlib.Path(__file__).resolve().parent
ds = work.parents[1]
chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
tmp = pathlib.Path(tempfile.mkdtemp())
out = work / "out"
out.mkdir(exist_ok=True)
img = lambda n: (work / "img" / n).as_uri()
logo = lambda ink: (ds / f"assets/logos/{ink}.svg").as_uri()

css = """<style>
*{box-sizing:border-box;margin:0}
body{width:1080px;height:1350px;overflow:hidden;position:relative;font-family:Geist;color:var(--ds-snow);background:var(--ds-night)}
body>*{position:absolute}
h1,h2,.big{font-family:var(--ds-font-display);font-weight:800;letter-spacing:-.015em;line-height:.92;text-wrap:balance}
h1{font-size:136px;left:72px;width:936px}
.g{font-family:Geist!important;font-weight:700!important;letter-spacing:-.035em!important;line-height:1.08!important}
.p{left:72px;width:936px;font-size:46px;line-height:1.32;font-weight:500;text-wrap:pretty}
.src{left:72px;bottom:56px;font-size:26px;opacity:.8}
.photo{left:0;width:1080px;object-fit:cover}
.fade{left:0;top:0;width:1080px;height:1350px}
.pill{display:inline-flex;align-items:center;height:104px;padding:0 52px;border-radius:999px;font-size:46px;font-weight:600;white-space:nowrap}
.v{background:var(--ds-brand);color:var(--ds-snow);box-shadow:0 9px 0 var(--ds-brand-ledge)}
.n{background:var(--ds-night);color:var(--ds-snow);box-shadow:0 9px 0 var(--ds-graphite)}
.lock{display:flex;gap:16px;align-items:center;font:700 38px var(--ds-font-wordmark)}
</style>"""

slides = [
# 1 title
f"""<img class=photo src="{img('bible.jpg')}" style="top:0;height:660px;object-position:50% 25%">
<div style="left:0;top:660px;width:1080px;height:690px;overflow:hidden"><img src="{img('pint.jpg')}" style="position:absolute;width:1900px;left:0;top:-1190px"></div>
<div class=fade style="background:linear-gradient(#0c0f19e6,#0c0f1900 34%,#0c0f1900 48%),linear-gradient(#0c0f1900 66%,#0c0f19f2 84%)"></div>
<h1 style="top:58px;font-size:180px;white-space:nowrap">Sunday service.</h1>
<h1 class=g style="top:900px;font-size:132px">In a pub.</h1>
<h1 class=g style="top:1136px;font-size:94px;color:var(--ds-purple-300);white-space:nowrap">Amen or God forbid?</h1>""",
# 2
f"""<img class=photo src="{img('church.jpg')}" style="top:0;height:1350px;object-position:50% 40%">
<div class=fade style="background:linear-gradient(#0c0f1900 40%,#0c0f19f2 68%)"></div>
<h1 style="top:800px;font-size:150px;white-space:nowrap">This isn't a joke.</h1>
<p class=p style="top:968px">Nearly 200 churches have closed in Wales since 2015. Now services could move into pubs, cafés and halls.</p>
<p class=src>Sources: National Churches Trust, BBC News</p>""",
# 3
"""<div class=fade style="background:var(--ds-surface-poster)"></div>
<div style="color:var(--ds-ink-on-poster);inset:0"><style>.k>*{position:absolute}</style><div class=k>
<h2 class=g style="left:72px;top:84px;font-size:80px">At least</h2>
<div class=big style="left:50px;top:170px;font-size:660px;line-height:.86;letter-spacing:0">300</div>
<h2 class=g style="left:72px;top:780px;width:936px;font-size:80px">more churches could close in Wales in the next ten years.</h2>
<p class=p style="top:1100px;font-size:48px">So church may have to go to the people.</p>
<p class=src style="top:1262px;bottom:auto;opacity:1">Source: National Churches Trust</p></div></div>""",
# 4
f"""<img class=photo src="{img('boat.jpg')}" style="top:0;height:1350px;object-position:50% 60%">
<div class=fade style="background:linear-gradient(#0c0f19f0 40%,#0c0f1966 66%,#0c0f1900 85%)"></div>
<h1 style="top:76px">Shocking? It's how church started.</h1>
<div style="left:72px;top:372px;width:936px"><style>.r{{margin-bottom:30px;font-size:48px;font-weight:600;line-height:1.2}}.r span{{display:block;font-size:32px;font-weight:400;color:var(--ds-purple-300);margin-top:4px}}</style>
<div class=r>Paul taught in a lecture hall.<span>Acts 19:9</span></div>
<div class=r>Jesus preached from a borrowed boat.<span>Luke 5:3</span></div>
<div class=r>The first believers met at home.<span>Romans 16:5</span></div></div>""",
# 5
f"""<img class=photo src="{img('taps.jpg')}" style="top:0;height:1350px;object-position:60% 30%">
<div class=fade style="background:linear-gradient(#0c0f1900 38%,#0c0f19f2 66%)"></div>
<h1 style="top:770px;font-size:132px;white-space:nowrap">It's already happening.</h1>
<p class=p style="top:920px">A Church of England group has held weekly services in a Greater Manchester pub.</p>
<p class=p style="top:1092px;color:var(--ds-purple-300)">They meet when the bar is closed. Relax.</p>
<p class=src>Source: Religion Unplugged, August 2025</p>""",
# 6
f"""<div class=fade style="background:var(--ds-surface-wash)"></div>
<h1 style="top:76px;color:var(--ds-ink-strong)">What do you need to start?</h1>
<img src="{img('laptop.jpg')}" style="right:72px;top:392px;width:400px;height:540px;border-radius:28px;object-fit:cover;object-position:60% 50%">
<div class="big g" style="left:72px;top:392px;width:520px;height:540px;display:flex;flex-direction:column;justify-content:space-between;font-size:70px;color:var(--ds-brand)"><div>A room.</div><div>A Bible.</div><div>A few people.</div><div>A laptop or<br>a phone.</div><div>A TV.</div></div>
<div style="left:72px;top:1010px;width:936px;padding:44px 48px;border-radius:28px;background:var(--ds-butter);color:var(--ds-ink-on-pastel);font-size:44px;line-height:1.32;font-weight:500">The TV is for the words. We use Cloud of Worship for that bit. It opens in your browser.</div>""",
# 7
f"""<div class=fade style="background:#e3e3e9"></div>
<img class=photo src="{img('face-clean.jpg')}" style="top:222px;height:1620px;mask-image:linear-gradient(transparent,#000 160px)">
<h1 style="top:70px;font-size:132px;color:var(--ds-ink-strong)">The building was never the church. You are.</h1>
<div class=fade style="background:linear-gradient(#0c0f1900 72%,#0c0f19e6 86%)"></div>
<p class=p style="top:1066px;font-size:50px;font-weight:600">So, final answer?</p>
<div style="left:72px;top:1158px;display:flex;gap:28px"><span class="pill v">Amen</span><span class=pill style="background:var(--ds-snow);color:var(--ds-night);box-shadow:0 9px 0 var(--ds-slate-400)">God forbid</span></div>""",
# 8
f"""<div class=fade style="background:var(--ds-surface-wash)"></div>
<div class=lock style="left:72px;top:66px;color:var(--ds-ink-strong)"><img src="{logo('cow-mark')}" height=52>Cloud of Worship</div>
<h1 style="top:172px;font-size:138px;color:var(--ds-ink-strong)">Church can happen anywhere.<br><span style="color:var(--ds-brand)">Your slides can too.</span></h1>
<img src="{img('app-slide.png')}" style="left:72px;top:592px;width:936px;height:526px;border-radius:28px;box-shadow:var(--ds-shadow-lift)">
<p class=p style="top:1172px;width:470px;font-size:34px;color:var(--ds-ink)">Songs and scripture on screen, even when the <nobr>Wi-Fi</nobr> drops.</p>
<span class="pill v" style="right:72px;top:1172px;height:96px;padding:0 42px;font-size:38px">Get started for free</span>""",
]

links = "".join(f'<link rel=stylesheet href="{(ds / n).as_uri()}">' for n in ("fonts.css", "tokens.css"))


def render(n, body):
    page, png = tmp / f"{n}.html", out / f"{n:02d}.png"
    page.write_text(f"<!doctype html><meta charset=utf-8>{links}{css}<body>{body}")
    subprocess.run([chrome, "--headless", "--disable-gpu", "--allow-file-access-from-files", "--hide-scrollbars",
                    "--window-size=1080,1350", "--virtual-time-budget=4000",
                    f"--screenshot={png}", page.as_uri()], check=True, capture_output=True, timeout=60)
    return png


with ThreadPoolExecutor(4) as pool:
    files = list(pool.map(render, range(1, len(slides) + 1), slides))

sheet = Image.new("RGB", (4 * 540 + 50, 2 * 675 + 30), "white")
for i, f in enumerate(files):
    sheet.paste(Image.open(f).convert("RGB").resize((540, 675)), (10 + i % 4 * 550, 10 + i // 4 * 685))
sheet.save(work / "check.png")
with zipfile.ZipFile(work / f"{work.name}.zip", "w") as z:
    for f in files:
        z.write(f, f.name)
