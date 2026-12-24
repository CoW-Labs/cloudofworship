#!/usr/bin/env python3
"""Build a meme carousel. Usage: build.py <folder with carousel.json, 1.gif..N.gif, photo.jpg>"""
import json, pathlib, subprocess, sys, tempfile, zipfile
from html import escape

import numpy as np
from PIL import Image, ImageOps

work = pathlib.Path(sys.argv[1]).resolve()
ds = pathlib.Path(__file__).resolve().parents[4] / "design-system"
cfg = json.loads((work / "carousel.json").read_text())
chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
tmp = pathlib.Path(tempfile.mkdtemp())
out = work / "out"
out.mkdir(exist_ok=True)
head = "<!doctype html><meta charset=utf-8>" + "".join(
    f'<link rel=stylesheet href="{(ds / n).as_uri()}">' for n in ("fonts.css", "tokens.css"))
# shrink headings until they fit their box, once the fonts have loaded
fit = """<script>document.fonts.ready.then(()=>{const h=document.querySelector('h1');let s=parseFloat(getComputedStyle(h).fontSize);
while(s>40&&(h.scrollWidth>h.clientWidth||h.scrollHeight>h.clientHeight+4))h.style.fontSize=(s-=2)+'px'})</script>"""


def run(*args):
    subprocess.run([str(a) for a in args], check=True, capture_output=True)


def shot(html, png):
    page = tmp / "s.html"
    page.write_text(head + html + fit)
    run(chrome, "--headless", "--disable-gpu", "--allow-file-access-from-files", "--hide-scrollbars",
        "--default-background-color=00000000", "--window-size=1080,1350", "--virtual-time-budget=3000",
        f"--screenshot={png}", page.as_uri())


X, Y, SIDE = 120, 350, 840
files = []
for n, s in enumerate(cfg["slides"], 1):
    shot(f"""<style>html,body{{margin:0;width:1080px;height:1350px;overflow:hidden;background:transparent;color:#fff;font-family:Geist}}
.hole{{position:absolute;left:{X}px;top:{Y}px;width:{SIDE}px;height:{SIDE}px;border-radius:40px;box-shadow:0 0 0 3000px #140a24}}
h1{{position:absolute;left:60px;width:960px;top:25px;height:300px;margin:0;display:flex;align-items:center;justify-content:center;text-align:center;font:700 88px/1.08 Geist;text-wrap:balance}}
p{{position:absolute;left:60px;width:960px;top:1225px;margin:0;text-align:center;font-size:56px;font-weight:600;color:#e9e0ff;white-space:nowrap}}</style>
<div class=hole></div><h1>{escape(s['text'])}</h1><p>{escape(s['line'])}</p>""", tmp / "o.png")
    x = {"left": "0", "center": "(iw-ow)/2", "right": "iw-ow"}[s.get("anchor", "center")]
    mp4 = out / f"{n:02d}.mp4"
    run("ffmpeg", "-y", "-ignore_loop", "0", "-i", work / f"{n}.gif", "-i", tmp / "o.png", "-filter_complex",
        f"[0:v]scale={SIDE}:{SIDE}:force_original_aspect_ratio=increase:flags=lanczos,crop={SIDE}:{SIDE}:{x},fps=30,"
        f"pad=1080:1350:{X}:{Y}:color=0x140a24[bg];[bg][1:v]overlay=0:0,format=yuv420p",
        "-t", "6", "-c:v", "libx264", "-crf", "18", mp4)
    files.append(mp4)

# closing poster: photo in the brand's lined purple duotone
p = cfg["poster"]
W, H = 936, 540
src = ImageOps.exif_transpose(Image.open(work / "photo.jpg")).convert("L")
photo = ImageOps.fit(src, (W, H), Image.LANCZOS, centering=(0.5, p.get("photo_focus", 0.2)))
g = np.clip((np.asarray(ImageOps.autocontrast(photo, 1), dtype=float) / 255 - .5) * 1.25 + .52, 0, 1)
cols = np.array([(10, 4, 28), (48, 6, 118), (112, 32, 210), (199, 140, 240), (246, 238, 255)], dtype=float)
rgb = np.stack([np.interp(g, [0, .22, .48, .75, 1], cols[:, i]) for i in range(3)], -1)
yy, xx = np.mgrid[0:H, 0:W]
lines = 0.5 + 0.5 * np.cos(2 * np.pi * (xx + yy) / 7.5)
rgb *= (1 - 0.48 * np.clip((lines - .45) * 2.2, 0, 1))[..., None]
rgb += np.random.default_rng(7).normal(0, 9, (H, W))[..., None]
Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8)).save(tmp / "photo.png")

a, b, c = (escape(t) for t in p["headline"])
poster = out / f"{len(files) + 1:02d}.png"
shot(f"""<style>body{{margin:0;width:1080px;height:1350px;overflow:hidden;position:relative;color:var(--ds-night);font-family:Geist;
background:radial-gradient(circle at 93% 7%,#ead9ff 0,transparent 30%),var(--ds-lavender-wash)}}
div,h1,p{{position:absolute;margin:0;box-sizing:border-box}}
.ring{{border:2px solid rgba(12,15,25,.09);border-radius:50%}}
h1{{left:72px;top:182px;width:936px;height:420px;font-family:var(--ds-font-display);font-size:136px;line-height:.9;letter-spacing:-.01em;font-weight:800;white-space:nowrap}}
h1 span{{font-weight:200}}
.photo{{left:72px;top:648px;width:{W}px;height:{H}px;border-radius:24px;overflow:hidden;box-shadow:0 24px 50px rgba(12,15,25,.3)}}
.note{{right:40px;top:604px;min-width:340px;padding:24px 30px;border-radius:18px;background:#fdf0d5;transform:rotate(4deg);box-shadow:0 18px 36px rgba(12,15,25,.28);white-space:nowrap}}
.note small{{display:block;font-size:24px}}.note b{{font:800 58px/1.05 var(--ds-font-display)}}
p{{left:72px;top:1232px;font-size:28px;line-height:1.4}}
.cta{{right:72px;top:1232px;height:82px;padding:0 40px;border-radius:999px;background:var(--ds-night);color:#fff;font-size:30px;font-weight:600;display:flex;align-items:center;box-shadow:0 7px 0 var(--ds-purple-500)}}</style>
<div class=ring style="width:900px;height:900px;left:460px;top:-430px"></div><div class=ring style="width:640px;height:640px;left:590px;top:-300px"></div>
<div style="left:72px;top:62px;display:flex;gap:14px;align-items:center;font-size:30px;font-weight:700"><img src="{(ds / 'assets/logos/cow-mark-ink.svg').as_uri()}" width=52>Cloud of Worship</div>
<h1>{a}<br><span>{b}</span><br>{c}</h1>
<div class=photo><img src="{(tmp / 'photo.png').as_uri()}"></div>
<div class=note><small>{escape(p['note_small'])}</small><b>{escape(p['note_big'])}</b></div>
<p>{escape(p['lede'])}<br>app.cloudofworship.com</p>
<div class=cta>Get started for free</div>""", poster)
files.append(poster)

# review sheet: six moments of each video, one row per slide
rows = []
for f in files[:-1]:
    row = tmp / f"row{f.stem}.png"
    run("ffmpeg", "-y", "-i", f, "-vf", "fps=1,scale=270:-1,tile=6x1", "-frames:v", "1", row)
    rows += ["-i", row]
run("ffmpeg", "-y", *rows, "-filter_complex", f"vstack={len(rows) // 2}", "-frames:v", "1", work / "check.png")

zpath = work / f"{work.name}.zip"
with zipfile.ZipFile(zpath, "w") as z:
    for f in files:
        z.write(f, f.name)
print(zpath)
print(poster)
