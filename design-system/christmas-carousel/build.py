# Renders the carousel slides. Usage: python3 build.py <folder with 1.gif to 7.gif>
import subprocess, sys, pathlib, tempfile
here = pathlib.Path(__file__).resolve().parent
ds = here.parent
gifs = pathlib.Path(sys.argv[1]).resolve()
slides = [
  ("POV: you\u2019re serving with the media team this Christmas", "Swipe. It gets worse."),
  ("\u201cCan you just add this quickly?\u201d", "The choir is already singing."),
  ("\u201cIt\u2019s only 14 videos.\u201d", "Sent at 8:57. Service is at 9."),
  ("\u201cWe changed the song.\u201d", "When? Just now."),
  ("\u201cNext verse. Next verse. Sorry, go back.\u201d", "Make up your mind."),
  ("\u201cYou people just click next, right?\u201d", "Deep breaths."),
  ("Tag your media person.", "Hug them. Merry Christmas."),
]
chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
X, Y, W, H = 120, 350, 840, 840
for n, (quote, line) in enumerate(slides, 1):
    last = False  # the logo lives on the end slide
    H = 780 if last else 840
    X = (1080 - 840) // 2
    W = 840
    logo = f'<div style="position:absolute;left:0;width:1080px;top:1255px;display:flex;gap:14px;justify-content:center;align-items:center;font:700 40px Geist"><img src="{(ds/"assets/logos/cow-mark.svg").as_uri()}" width=52>Cloud of Worship</div>' if last else ""
    html = f"""<!doctype html><meta charset=utf-8>
<link rel=stylesheet href="{(ds/'fonts.css').as_uri()}"><link rel=stylesheet href="{(ds/'tokens.css').as_uri()}">
<style>html,body{{margin:0;width:1080px;height:1350px;overflow:hidden;background:transparent;color:#fff;font-family:Geist}}
.hole{{position:absolute;left:{X}px;top:{Y}px;width:{W}px;height:{H}px;border-radius:40px;box-shadow:0 0 0 3000px #140a24}}
h1{{position:absolute;left:60px;width:960px;top:25px;height:300px;margin:0;display:flex;align-items:center;justify-content:center;text-align:center;
font:700 88px/1.08 Geist;text-wrap:balance}}
p{{position:absolute;left:60px;width:960px;top:{1155 if last else 1225}px;margin:0;text-align:center;font-size:56px;font-weight:600;color:#e9e0ff}}</style>
<div class=hole></div><h1>{quote}</h1><p>{line}</p>{logo}
"""
    tmp = pathlib.Path(tempfile.mkdtemp())
    (tmp/"s.html").write_text(html)
    subprocess.run([chrome, "--headless", "--disable-gpu", "--allow-file-access-from-files", "--hide-scrollbars",
        "--default-background-color=00000000", "--window-size=1080,1350", "--virtual-time-budget=3000",
        f"--screenshot={tmp/'o.png'}", (tmp/"s.html").as_uri()], check=True, capture_output=True)
    mp4 = here/f"slide-{n}.mp4"
    flt = (f"[0:v]scale={W}:{H}:force_original_aspect_ratio=increase:flags=lanczos,crop={W}:{H}:{'iw-ow' if n == 7 else '(iw-ow)/2'},fps=30,"
           f"pad=1080:1350:{X}:{Y}:color=0x140a24[bg];[bg][1:v]overlay=0:0,format=yuv420p")
    subprocess.run(["ffmpeg","-y","-loglevel","error","-ignore_loop","0","-i",str(gifs/f"{n}.gif"),"-i",str(tmp/"o.png"),
        "-filter_complex",flt,"-t","6","-c:v","libx264","-crf","18",str(mp4)], check=True)
    subprocess.run(["ffmpeg","-y","-loglevel","error","-ss","1","-i",str(mp4),"-frames:v","1",str(here/f"slide-{n}.png")], check=True)

subprocess.run([sys.executable, str(here/"end_slide.py")], check=True)
