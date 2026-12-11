"""The Pillar launch film's soundtrack, and the beat map the picture follows.

The arc, in video time (stage.html is authored in the same seconds):
  0      The film opens on the phone buzzing. Saturday, 11:48pm. A clock ticks once a second under each line of copy; the phone
         buzzes (and the frame shakes) as the minister, the song leader and the announcer
         each send something for Sunday. A soft whoosh each time the camera goes to the phone.
  10.45  Silence. Everything stops for a breath.
  11.15  A heavenly choir swells and a riser climbs as a pillar of cloud rises: "Meet Pillar."
  15.9   The drop: a choir hit, and the gospel groove comes in where its drums start. Pillar
         works on the beat: soft phone-keyboard taps as the text appears, a pop as it is sent, a sparkle for
         each step, a whoosh as the changes fly to the stack, a camera shutter for the notes,
         a swoosh for the pasted lyrics.
  42.35  The control center comes up at dawn: a gust, and a pop as each slide lands in it; a
         sparkle as the schedule fills. A hymn goes live (47.9) under an angel choir.
  51.4   The groove fades out. A message to Pillar pops in; then the wait, in near silence,
         three clock ticks while the dots bounce.
  54.7   One dot becomes the mark: choir hit, and the track's final chord, ringing out under
         the name and the address.

Sources are from Pixabay (Pixabay Content License) and are fetched into music/src, not committed.
Writes music/bed.wav and music/timing.json (anchors, beats, stop, end) for render.mjs.

Needs: pip install librosa (brings numpy, scipy, soundfile); ffmpeg on PATH.
Run from sites/pillar-promo: python3 music/score.py
"""
import json, pathlib, urllib.request
import numpy as np, librosa, soundfile as sf
from scipy.signal import butter, sosfilt

here = pathlib.Path(__file__).parent
SRC = here / "src"; SRC.mkdir(exist_ok=True)
CDN = "https://cdn.pixabay.com/download/audio/"
FILES = {  # name: (path on cdn.pixabay.com, Pixabay page)
    "gospel": ("2026/08/17/audio_e04000bf45.mp3", "music/religious-theme-gospel-song-praise-worship-586981"),
    "clock": ("2025/06/10/audio_63b6707ae6.mp3", "sound-effects/film-special-effects-slow-cinematic-clock-ticking-357979"),
    "buzz": ("2022/03/15/audio_fbf21aa1e9.mp3", "sound-effects/technology-mobile-phone-vibration-77849"),
    "choir": ("2026/04/06/audio_a001b88aef.mp3", "sound-effects/musical-heavenly-choir-515273"),
    "angel": ("2026/01/08/audio_3c05ec0af1.mp3", "sound-effects/musical-angel-choir-463220"),
    "riser": ("2025/08/15/audio_ef53277d11.mp3", "sound-effects/film-special-effects-swoosh-riser-reverb-390309"),
    "gust": ("2026/02/02/audio_a0657bfee6.mp3", "sound-effects/film-special-effects-epic-whoosh-gust-478374"),
    "dah": ("2026/07/31/audio_eca71326e2.mp3", "sound-effects/musical-digital-choir-hit-dah-577884"),
    "pop": ("2025/05/29/audio_145c0e7b22.mp3", "sound-effects/film-special-effects-bubble-pop-06-351337"),
    "sparkle": ("2024/02/07/audio_bb7956a921.mp3", "sound-effects/film-special-effects-magic-sparkle-190030"),
    "shutter": ("2021/08/04/audio_c61ad10486.mp3", "sound-effects/technology-camera-shutter-6305"),
}
SR = 44100

def load(name):
    f = SRC / f"{name}.mp3"
    if not f.exists():
        req = urllib.request.Request(CDN + FILES[name][0], headers={"User-Agent": "Mozilla/5.0", "Referer": "https://pixabay.com/"})
        f.write_bytes(urllib.request.urlopen(req).read())
    y, _ = librosa.load(f, sr=SR, mono=False)
    return np.vstack([y, y]) if y.ndim == 1 else y

S = {k: load(k) for k in FILES}
db = lambda d: 10 ** (d / 20)
sec = lambda s: int(round(s * SR))

# ── the timeline, in video seconds (the same as stage.html's) ──
DROP = 15.9            # the groove's drums come in (track 21.293s)
OUT = 52.2             # the groove has faded out under the message to Pillar
FINAL = 54.7           # the track's final chord (132.25s) as the dot becomes the mark
END = 60.5
T_DROP, T_FINAL = 21.293, 132.25
BUZZ = [0.05, 3.55, 4.3, 6.9]
TO_PHONE = [3.35, 6.65]                                           # the camera goes to the phone
TYPING = [(19.0, 21.9, 91, 6), (29.5, 30.6, 33, 5), (36.15, 37.2, 33, 5)]   # start, end, characters, a capture every
SENDS = [21.95, 30.65, 37.25]
STEPS = [22.55, 22.9, 23.25, 23.6, 31.35, 31.7, 32.05, 37.95, 38.3, 38.65]
STACK = [25.6, 32.45, 39.05]                                          # the changes fly to the stack
CC, SWAP, LIVE = 42.35, 44.3, 47.9
LANDS = [CC + .25 + i * .1 + .55 for i in range(13)]

bed = np.zeros((2, sec(END + .5)), dtype=np.float32)

def fade(y, fin=0.0, fout=0.0):
    y = y.copy(); n = y.shape[1]
    if fin: k = min(n, sec(fin)); y[:, :k] *= np.linspace(0, 1, k) ** 2
    if fout: k = min(n, sec(fout)); y[:, -k:] *= np.linspace(1, 0, k) ** 2
    return y

def put(y, at, gain=0.0, fin=0.0, fout=0.0):
    y = fade(y, fin, fout) * db(gain)
    a = sec(at); b = min(bed.shape[1], a + y.shape[1])
    if b > a: bed[:, a:b] += y[:, :b - a]

def clip(name, a=0.0, b=None):
    y = S[name]; return y[:, sec(a):(sec(b) if b is not None else None)]

def lowpass(y, hz):
    return sosfilt(butter(4, hz, "low", fs=SR, output="sos"), y, axis=1).astype(np.float32)

def highpass(y, hz):
    return sosfilt(butter(2, hz, "high", fs=SR, output="sos"), y, axis=1).astype(np.float32)

# 0 · Saturday night: the clock, the phone buzzing, a breath of air each time we go to the phone
put(clip("clock", 0, 8.11), 0.0, -4, fin=.05, fout=.05)
put(clip("clock", 1.0, 3.5), 8.05, -4, fin=.05, fout=.04)       # the clock goes on until the silence
for t in BUZZ: put(clip("buzz", 0, .72), t, -3, fout=.12)
for t in TO_PHONE: put(clip("gust", .2, .9), t - .15, -17, fin=.1, fout=.3)

# 11.15 · the pillar of cloud: choir swell, riser, a gust
put(clip("choir", 0, 6.5), 11.15, -9, fin=.9, fout=1.4)
put(clip("riser", 1.5), DROP - (S["riser"].shape[1] / SR - 1.5) - .04, -5, fin=.4)
put(clip("gust", 0, 3.0), 11.6, -8, fin=.2, fout=1.0)

# 15.9 · the drop: the groove from where its drums start, through the control center
put(clip("dah"), DROP - .03, -6)
put(clip("gospel", T_DROP - .02, T_DROP + (OUT - DROP)), DROP - .02, -3, fin=.02, fout=.8)

# Pillar at work, on the beat
# A phone keyboard's tap: a soft, short tick, not a mechanical key. Made here: a few
# milliseconds of band-passed noise over a quick high "tock", each one a little different.
rng = np.random.default_rng(3)
def key_tap(seed):
    r = np.random.default_rng(seed); n = sec(.022); tt = np.arange(n) / SR
    noise = sosfilt(butter(2, [2600, 7000], "band", fs=SR, output="sos"), r.standard_normal(n)) * np.exp(-tt / .0025)
    tock = np.sin(2 * np.pi * r.uniform(1500, 1750) * tt) * np.exp(-tt / .006) * .35
    y = (noise * .55 + tock).astype(np.float32); y /= np.max(np.abs(y))
    return np.vstack([y, y])
def shot_times(a, b, n, every):
    # the stage swaps to a new capture of the composer at these times (stage.html: types() and seq())
    marks = list(range(every, n, every)) + [n]
    return [a + (b - a) * i / max(1, len(marks) - 1) for i in range(len(marks))]
for a, b, n, every in TYPING:
    ts = shot_times(a, b, n, every)
    # a tap as each new piece of text appears, and one between: a quick thumb, in step with the screen
    taps = [t for i, t in enumerate(ts) for t in ([t] if i == 0 else [(ts[i - 1] + t) / 2, t])]
    for i, t in enumerate(taps):
        put(key_tap(i + int(a * 10)), t - .005 + rng.uniform(-.008, .008), -8 - rng.uniform(0, 4))
tap = key_tap(99)
for t in SENDS: put(clip("pop"), t - .1, -3)
for t in STEPS: put(clip("sparkle", 0, .45), t, -17, fout=.2)
for t in STACK: put(clip("gust", 0, .9), t - .3, -12, fin=.15, fout=.3)
put(clip("shutter"), 29.05, -2)
put(clip("gust", 0, .8), 35.6, -10, fin=.1, fout=.3)

# 42.35 · the control center: a gust as it comes up, a pop for each slide that lands
put(clip("gust", 0, 2.2), CC - .3, -8, fin=.2, fout=.8)
for i, t in enumerate(LANDS): put(clip("pop"), t - .08, -13 - 2 * (i % 3))
put(clip("sparkle", 0, 1.2), SWAP, -12, fout=.5)
put(clip("pop"), LIVE - .06, -5)                                 # the hymn goes live
put(clip("angel", 0, 5.5), LIVE, -12, fin=.6, fout=1.4)
for t in (46.35, 49.6): put(clip("gust", 0, .5), t - .12, -13, fin=.05, fout=.25)   # the cuts to the copy

# 51.4 · the message to Pillar, and the wait: near silence, three ticks
put(clip("pop"), 51.6 - .08, -4)
put(clip("pop"), 52.3 - .08, -8)
for t in (52.8, 53.5, 54.0): put(clip("clock", 0, .45), t, -9, fout=.2)
put(clip("riser", 4.6), FINAL - (S["riser"].shape[1] / SR - 4.6) - .02, -10, fin=.3)

# 54.7 · the mark: the choir hit and the track's final chord
put(clip("dah"), FINAL - .03, -2)
put(clip("gospel", T_FINAL - .03, T_FINAL + (END - FINAL)), FINAL - .03, 2, fin=.02, fout=1.5)
put(clip("sparkle", 0, 1.6), FINAL + .3, -13, fout=.6)
put(clip("gust", 0, 1.2), FINAL - .1, -11, fin=.05, fout=.5)    # the mark swells out of the dark
put(clip("pop"), FINAL + 1.5, -10)                               # the button rises
put(tap, FINAL + 3.6 - .02, -6)                                  # the cursor presses it: a click
put(clip("pop"), FINAL + 3.6, -6)

peak = np.max(np.abs(bed))
bed *= db(-1) / peak
sf.write(here / "bed.wav", bed.T, SR)

# beats of the groove, in video time, for the picture's on-beat pulses
y, sr = librosa.load(SRC / "gospel.mp3", sr=22050, mono=True)
_, tb = librosa.beat.beat_track(y=y, sr=sr, units="time", start_bpm=86)
beats = [round(float(b - T_DROP + DROP), 3) for b in tb if DROP - .01 <= b - T_DROP + DROP < OUT - .8]
json.dump({"anchors": [[0, 0], [END, END]], "beats": beats, "stop": END, "end": END}, open(here / "timing.json", "w"))
print(f"bed.wav {bed.shape[1] / SR:.2f}s peak {peak:.2f}; {len(beats)} beats")
