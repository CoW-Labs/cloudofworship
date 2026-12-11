"""The Pillar launch film's soundtrack, and the beat map the picture follows.

The arc, in video time (the picture is authored in the same seconds):
  0      Saturday, 11:48pm. A clock ticks once a second; the phone buzzes as the minister,
         the song leader and the announcer each send something for Sunday.
  8.4    Silence. Everything stops for a breath.
  9.2    A heavenly choir swells and a riser climbs as a pillar of cloud rises; a gust of
         wind as it gathers the messages up.
  13.93  The drop: a choir hit, and the gospel groove comes in where its drums start. Pillar
         works on the beat: a pop as each message is sent, a sparkle for each step, a
         whoosh as each change lands, a camera shutter for the notes, a swoosh for the
         pasted lyrics.
  33.43  The groove cuts dead on a bar line. One clock tick in the silence.
  33.9   Dawn. An angel choir, warm and slow: relief.
  39.9   The groove's last bars return under Pillar's reply, and its final chord lands as
         the reply finishes (44.72), then rings out under the address.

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

# ── the timeline, in video seconds ──
DROP = 13.93           # the groove's drums come in (track 21.293s)
CUT = 33.43            # seven bars later the groove stops dead
DAWN = 33.9
FINAL = 44.72          # the track's final chord (132.25s) lands as Pillar's reply finishes
END = 48.6
T_DROP, T_FINAL = 21.293, 132.25
BACK_IN = 39.9         # the groove's last bars come back
TYPING = [(15.32, 18.11, 91), (22.6, 23.68, 33), (26.8, 27.86, 33)]   # start, end, characters
SENDS = [18.11, 23.68, 27.86]
STEPS = [18.8, 19.15, 19.5, 19.85, 24.38, 24.73, 25.08, 28.56, 28.9, 29.25]
LANDS = [20.2, 25.43, 29.6]
BUZZ = [1.9, 3.5, 5.0, 6.3]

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

# 0 · Saturday night: the clock, and the phone buzzing
put(clip("clock", 0, 8.35), 0.0, -4, fin=.05, fout=.06)
for t in BUZZ: put(clip("buzz", 0, .72), t, -5, fout=.12)

# 9.2 · the pillar of cloud: choir swell, riser, a gust
put(clip("choir", 0, 7.0), 9.2, -9, fin=.9, fout=1.6)
put(clip("riser", 1.5), DROP - (S["riser"].shape[1] / SR - 1.5) - .04, -5, fin=.4)
put(clip("gust", 0, 3.0), 9.9, -8, fin=.2, fout=1.0)

# 13.93 · the drop: the groove from where its drums start, to the cut
put(clip("dah"), DROP - .03, -6)
put(clip("gospel", T_DROP - .02, T_DROP + (CUT - DROP)), DROP - .02, -3, fin=.02, fout=.03)

# Pillar at work, on the beat
tap = highpass(clip("clock", .05, .14), 1800)
for a, b, n in TYPING:
    for i in range(n // 3):
        put(tap, a + (b - a) * i / max(1, n // 3 - 1), -21 - 3 * (i % 2))
for t in SENDS: put(clip("pop"), t - .1, -3)
for t in STEPS: put(clip("sparkle", 0, .45), t, -17, fout=.2)
for t in LANDS: put(clip("gust", .0, .9), t - .35, -12, fin=.15, fout=.3)
put(clip("shutter"), 22.27, -2)
put(clip("gust", 0, .8), 26.3, -10, fin=.1, fout=.3)

# 33.43 · the cut: one tick in the silence, then dawn
put(clip("clock", 0, .5), 33.6, -6, fout=.2)
put(clip("angel", 0, 7.4), DAWN, -7, fin=.8, fout=1.6)

# 39.9 · the groove's last bars under Pillar's reply; the final chord as it finishes
a = T_FINAL - (FINAL - BACK_IN)
put(clip("gospel", a, a + (END - BACK_IN)), BACK_IN, -3, fin=.6, fout=1.2)
put(clip("pop"), 40.5, -5)
put(clip("pop"), FINAL - .08, -4)

peak = np.max(np.abs(bed))
bed *= db(-1) / peak
sf.write(here / "bed.wav", bed.T, SR)

# beats of the groove, in video time, for the picture's on-beat pulses
y, sr = librosa.load(SRC / "gospel.mp3", sr=22050, mono=True)
_, tb = librosa.beat.beat_track(y=y, sr=sr, units="time", start_bpm=86)
beats = [round(float(b - T_DROP + DROP), 3) for b in tb if DROP - .01 <= b - T_DROP + DROP < CUT]
# the tracker loses the beat as the song winds down, so count back from the final chord instead
beats += sorted(round(FINAL - k * 60 / 86.13, 3) for k in range(0, 8) if FINAL - k * 60 / 86.13 >= BACK_IN + .4)
json.dump({"anchors": [[0, 0], [END, END]], "beats": beats, "stop": END, "end": END}, open(here / "timing.json", "w"))
print(f"bed.wav {bed.shape[1] / SR:.2f}s peak {peak:.2f}; {len(beats)} beats")
