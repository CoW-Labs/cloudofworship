# Slide 8: poster layout with the brand's lined purple photo treatment.
import subprocess, pathlib, tempfile
import numpy as np
from PIL import Image, ImageOps

here = pathlib.Path(__file__).resolve().parent
ds = here.parent
tmp = pathlib.Path(tempfile.mkdtemp())
W, H = 936, 540

src = Image.open(here/"end-photo.jpg").convert("L")
sw, sh = src.size
# head, fist and laptop
crop = src.crop((0, int(sh*.11), sw, int(sh*.11) + int(sw*H/W))).resize((W, H), Image.LANCZOS)
g = np.asarray(ImageOps.autocontrast(crop, 1), dtype=float) / 255
g = np.clip((g - .5) * 1.25 + .52, 0, 1)
stops = [0, .22, .48, .75, 1]
cols = np.array([(10,4,28), (48,6,118), (112,32,210), (199,140,240), (246,238,255)], dtype=float)
rgb = np.stack([np.interp(g, stops, cols[:, i]) for i in range(3)], -1)
yy, xx = np.mgrid[0:H, 0:W]
line = 0.5 + 0.5 * np.cos(2*np.pi * (xx + yy) / 7.5)          # 45 degree lines
rgb *= (1 - 0.48 * np.clip((line - .45) * 2.2, 0, 1))[..., None]
rgb += np.random.default_rng(7).normal(0, 9, (H, W))[..., None]   # grain
Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8)).save(tmp/"photo.png")

mark = (ds/"assets/logos/cow-mark-ink.svg").as_uri()
html = f"""<!doctype html><meta charset=utf-8><link rel=stylesheet href="{(ds/'fonts.css').as_uri()}"><link rel=stylesheet href="{(ds/'tokens.css').as_uri()}">
<style>body{{margin:0;width:1080px;height:1350px;overflow:hidden;position:relative;color:var(--ds-night);font-family:Geist;
background:radial-gradient(circle at 93% 7%,#ead9ff 0,transparent 30%),var(--ds-lavender-wash)}}
div,h1,p{{position:absolute;margin:0;box-sizing:border-box}}
.ring{{border:2px solid rgba(12,15,25,.09);border-radius:50%}}
h1{{left:72px;top:182px;font-family:var(--ds-font-display);font-size:136px;line-height:.9;letter-spacing:-.01em;font-weight:800;white-space:nowrap}}
h1 span{{font-weight:200}}
.photo{{left:72px;top:648px;width:{W}px;height:{H}px;border-radius:24px;overflow:hidden;box-shadow:0 24px 50px rgba(12,15,25,.3)}}
.note{{right:40px;top:604px;width:340px;padding:24px 30px;border-radius:18px;background:#fdf0d5;transform:rotate(4deg);box-shadow:0 18px 36px rgba(12,15,25,.28)}}
.note small{{display:block;font-size:24px}}.note b{{font:800 58px/1.05 var(--ds-font-display)}}
p{{left:72px;top:1232px;font-size:28px;line-height:1.4}}
.cta{{right:72px;top:1232px;height:82px;padding:0 40px;border-radius:999px;background:var(--ds-night);color:#fff;font-size:30px;font-weight:600;display:flex;align-items:center;box-shadow:0 7px 0 var(--ds-purple-500)}}</style>
<div class=ring style="width:900px;height:900px;left:460px;top:-430px"></div><div class=ring style="width:640px;height:640px;left:590px;top:-300px"></div>
<div style="left:72px;top:62px;display:flex;gap:14px;align-items:center;font-size:30px;font-weight:700"><img src="{mark}" width=52>Cloud of Worship</div>
<h1>They saw Christmas.<br><span>You saw</span><br>everything.</h1>
<div class=photo><img src="{(tmp/'photo.png').as_uri()}"></div>
<div class=note><small>Before next Sunday</small><b>Make it easier.</b></div>
<p>Songs and scripture in seconds.<br>app.cloudofworship.com</p>
<div class=cta>Get started for free</div>"""
(tmp/"s.html").write_text(html)
subprocess.run(["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "--headless", "--disable-gpu", "--allow-file-access-from-files",
    "--hide-scrollbars", "--window-size=1080,1350", "--virtual-time-budget=3000", f"--screenshot={here/'slide-8.png'}", (tmp/"s.html").as_uri()],
    check=True, capture_output=True)
