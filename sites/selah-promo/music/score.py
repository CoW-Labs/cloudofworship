"""The Selah promo's soundtrack, and the beat map the picture follows.

The arc, in video time:
  0      Solemn. A clock ticks on the beat under "Somebody counted every Sunday."; a reverse
         cymbal pulls into...
  ~4s    The groove (Stomp Groove, 123 BPM) drops in on the depth-of-field list, carries the
         CRT (8-bit start blip on PRESS START, a whoosh into the flash) and the opening card.
  ~14.6  The quiz: the music tape-stops as the cursor arrives. A mouse click in silence, then a
         glockenspiel "correct".
  ~16    Solemn. Amazing Grace on solo piano under the song card and the verse.
  ~23    The groove's own breakdown comes back under a closed low-pass filter and opens up,
         with a reverse cymbal, as the hymn fades...
  ~27    ...and drops at full volume on the stamp cloud. Team, then "We paid attention" with a
         note counter, paper flutter and a till's ka-ching on "attention".
  ~39    The track's ending builds under the teaser cards and stops dead on "Selah '26".
  end    The hymn's last chord rings under the end card; a click as the button is pressed.

Sources are from Pixabay (Pixabay Content License) and are fetched into music/src, not committed.

Writes music/bed.wav and music/timing.json, which render.mjs reads:
  anchors  [stage time, video time] pairs; the stage's clock is warped linearly between them
  beats    beat times in video time, for the on-beat pulses (none during the hymn)
  end      the film's length in seconds

Needs: pip install librosa (brings numpy, scipy, soundfile); ffmpeg on PATH.
Run from sites/selah-promo: python3 music/score.py
"""
import json, pathlib, subprocess, urllib.request
import numpy as np, librosa, soundfile as sf
from scipy.signal import butter, sosfilt, sosfilt_zi

here = pathlib.Path(__file__).parent
SRC = here / "src"; SRC.mkdir(exist_ok=True)
CDN = "https://cdn.pixabay.com/download/audio/"
FILES = {  # name: (path on cdn.pixabay.com, Pixabay page)
    "groove": ("2022/03/15/audio_ac9d7c8402.mp3", "music/upbeat-stomp-groove-main-93728"),
    "hymn": ("2026/11/09/audio_165edad905.mp3", "music/classical-piano-amazing-grace-634330"),
    "tick": ("2022/03/15/audio_de32183607.mp3", "sound-effects/household-clock-tick-76039"),
    "click": ("2025/01/20/audio_9afb73ceb5.mp3", "sound-effects/film-special-effects-mouse-click-290204"),
    "correct": ("2026/03/18/audio_16d4ba42d9.mp3", "sound-effects/technology-glock-correct-answer-504462"),
    "whoosh": ("2026/02/02/audio_89b1f3f381.mp3", "sound-effects/film-special-effects-epic-whoosh-478371"),
    "gamestart": ("2021/08/04/audio_dea21d9092.mp3", "sound-effects/film-special-effects-game-start-6104"),
    "counter": ("2022/03/24/audio_8c8bc7610c.mp3", "sound-effects/film-special-effects-banknote-counter-106014"),
    "flutter": ("2021/08/03/audio_2d01f5f5b9.mp3", "sound-effects/household-paper-flutter-5933"),
    "revcymbal": ("2024/09/12/audio_aa218b5f26.mp3", "sound-effects/musical-reverse-cymbal-sound-effect-239951"),
    "kaching": ("2022/11/04/audio_7650b73fdb.mp3", "sound-effects/film-special-effects-cash-register-kaching-sound-effect-125042"),
    "glitter": ("2021/08/04/audio_36412e8850.mp3", "sound-effects/film-special-effects-sfx-accent-eye-glitter-tinkle-1-6342"),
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

# ---------- the groove's beat grid (checked at 22.05 kHz) ----------
g22, _ = librosa.load(SRC / "groove.mp3", sr=22050)
_, B = librosa.beat.beat_track(y=g22, sr=22050, units="time")
B = list(B); B.append(B[-1] + np.mean(np.diff(B[-8:])))
BP = float(np.mean(np.diff(B[:16])))
STOP = 92.62                                  # the track stops dead here

# ---------- the clock: where each section starts, in video time ----------
TICK0 = 0.12
G0 = TICK0 + 8 * BP                           # groove downbeat after eight ticks
def bt(k):
    """Track time of beat k; a fractional k falls between beats."""
    i = int(k); return B[i] + (k - i) * (B[i + 1] - B[i])
vA = lambda i: G0 + bt(i) - B[0]              # first groove section, beats 0..21
TS = vA(22)                                   # tape stop
TT = TS + 0.85                                # the click
TM = TT + 0.32                                # answer turns mint, "correct"
SC = TT + 1.05                                # song card; the hymn
D = SC + 11.0                                 # the drop
vB = lambda i: D + bt(i) - B[92]               # second groove section, beats 92..119
J = vB(120)                                   # cut into the ending: 120 and 184 are both phrase downbeats, 64 beats apart
vC = lambda i: J + B[i] - B[184]              # ending, beats 184..191
STOPv = J + STOP - B[184]                # the dead stop
END = round(STOPv + 4.6, 3)

anchors = [
    (0, 0), (3.3, G0),
    (4.05, vA(2)), (4.87, vA(4)), (5.69, vA(6)), (6.95, vA(8)),
    (9.15, vA(12)), (11.3, vA(16)), (13.35, vA(20)),
    (14.55, TS), (14.65, TT), (14.75, TM), (15.35, SC),
    (17.6, SC + 5.0),                         # song card → verse
    (21.25, D),                               # verse → stamp cloud, on the drop
    (21.6, vB(93)), (23.64, vB(97.5)), (25.3, vB(100)),
    (30.65, vB(112)), (31.4, vB(114)),        # the team in one schedule; "attention" lands with the till
    (33.95, vC(184)), (36.9, vC(190)), (37.55, STOPv), (41.8, END),
]
def video(t):
    for (s0, v0), (s1, v1) in zip(anchors, anchors[1:]):
        if t <= s1: return v0 + (v1 - v0) * (t - s0) / (s1 - s0)
    return anchors[-1][1]

# ---------- mixing ----------
N = int((END + .5) * SR)
mix = np.zeros((2, N), np.float32)
sec = lambda t: int(round(t * SR))
def fades(x, fin=0.0, fout=0.0):
    x = x.copy(); n = x.shape[1]
    if fin: k = min(n, sec(fin)); x[:, :k] *= np.linspace(0, 1, k)
    if fout: k = min(n, sec(fout)); x[:, n - k:] *= np.linspace(1, 0, k)
    return x
def put(x, at, gain_db=0.0, fin=0.0, fout=0.0):
    x = fades(x, fin, fout) * db(gain_db); a = sec(at)
    if a < 0: x = x[:, -a:]; a = 0
    n = min(x.shape[1], N - a); mix[:, a:a + n] += x[:, :n]
def clip(name, a, b=None):
    y = S[name]; return y[:, sec(a): sec(b) if b is not None else None]
def at_peak(name, t, peak):
    """Place a clip so the moment `peak` (seconds into it) lands on video time t."""
    return t - peak

# Opening: a clock tick on each beat, getting a little louder as it counts
tick = clip("tick", 2.83, 3.15)
for k in range(8): put(tick, TICK0 + k * BP - 0.03, 22 + k * .8, fout=.08)
put(clip("glitter", 0, 2.5), video(1.0), 6, fout=1.0)
put(S["revcymbal"], at_peak("revcymbal", G0, 1.42), -6)

# Groove, part one
put(clip("groove", B[0], B[22]), G0, 0, fout=.004)
put(S["gamestart"], video(9.15) - 0.03, 4)
put(S["whoosh"], at_peak("whoosh", video(11.3), 0.6), -4)

# Tape stop: the next 0.7s of the groove, played at a rate falling to zero
src = clip("groove", B[22], B[22] + 1.0); Ts = 0.55
u = np.arange(sec(Ts)) / SR; pos = (u - u ** 2 / (2 * Ts)) * SR   # rate 1 → 0
stop = np.vstack([np.interp(pos, np.arange(src.shape[1]), ch) for ch in src])
put(stop, TS, 0, fout=.06)
put(S["click"], TT - 0.06, -3)
put(S["correct"], at_peak("correct", TM, 0.39), -8, fout=1.5)

# Hymn: Amazing Grace from just before its pickup; fades as the riser opens
hy = clip("hymn", 0.9, 0.9 + (D - SC) + 0.4)
# ride the piano's quiet sustains up (at most +8 dB) so the solemn bit breathes but never goes dead
w = sec(0.8); env = np.sqrt(np.convolve(hy.mean(0) ** 2, np.ones(w) / w, mode="same")) + 1e-5
hy = hy * np.clip((np.percentile(env, 80) / env) ** 0.6, 1, db(8))
put(hy, SC + 0.2, 11.5, fin=.4, fout=2.2)
put(clip("glitter", 0, 2.5), video(18.9), 8, fout=1.0)        # "light unto my path"

# Riser: the groove's breakdown (beats 84–92) through a low-pass opening from 250 Hz to 18 kHz
rs = clip("groove", B[84], B[92]); n = rs.shape[1]; out = np.zeros_like(rs); blk = 1024
zi = None
for i0 in range(0, n, blk):
    f = i0 / n; fc = 250 * (18000 / 250) ** (f ** 1.6)
    sos = butter(2, fc, btype="low", fs=SR, output="sos")
    if zi is None: zi = np.stack([sosfilt_zi(sos) * rs[c, 0] for c in range(2)])
    for c in range(2): out[c, i0:i0 + blk], zi[c] = sosfilt(sos, rs[c, i0:i0 + blk], zi=zi[c])
out *= np.linspace(db(-16), db(-2), n)
put(out, D - (B[92] - B[84]), 0, fin=.3, fout=.004)
put(S["revcymbal"], at_peak("revcymbal", D, 1.42), -3)

# Groove, part two (the drop), then the ending
XF = 0.03                                     # equal-power crossfade across the splice
xin, xout = np.sqrt(np.linspace(0, 1, sec(XF))), np.sqrt(np.linspace(1, 0, sec(XF)))
a = clip("groove", B[92], B[120] + XF / 2); a[:, -sec(XF):] *= xout
b = clip("groove", B[184] - XF / 2, STOP); b[:, :sec(XF)] *= xin
put(a, D, 0, fin=.004); put(b, J - XF / 2, 0, fout=.01)
put(S["whoosh"], at_peak("whoosh", J, 0.6), -12)          # air under the cut into the teaser

# "We paid attention": note counter, paper, the till
put(clip("counter", 0, 2.2), video(30.7), -9, fout=.6)
put(clip("flutter", 0, 3.2), video(30.7), -14, fin=.2, fout=1.2)
put(S["kaching"], at_peak("kaching", video(31.4), 0.55), -4, fout=1.0)

# After the stop: a short ring, the hymn's last chord, and the button's click
ring = clip("groove", STOP - 0.5, STOP)
ring = np.hstack([ring, np.zeros((2, sec(3)), np.float32)])
d = [sec(x) for x in (.18, .36, .62, .95, 1.4, 1.9)]; g = [.5, .38, .27, .18, .11, .06]
wet = np.zeros_like(ring)
for di, gi in zip(d, g): wet[:, di:] += ring[:, :-di] * gi
put(wet[:, sec(.5):], STOPv, -6, fout=2.4)
put(clip("hymn", 54.45, 60.5), STOPv + 0.3, 8.5, fin=.08, fout=2.0)
put(S["click"], video(40.5) - 0.06, -5)

# ---------- master: trim, loudness to about -14 LUFS, peaks under -1 dBTP ----------
mix = mix[:, :sec(END)]
tmp = here / "_mix.wav"; sf.write(tmp, mix.T, SR, subtype="FLOAT")
subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(tmp), "-af", "loudnorm=I=-14:TP=-1:LRA=11,alimiter=limit=0.89:level=false",
                "-ar", str(SR), "-c:a", "pcm_s16le", str(here / "bed.wav")], check=True)
tmp.unlink()

beats = [TICK0 + k * BP for k in range(8)] + [vA(i) for i in range(22)] + [vB(i) for i in range(92, 120)] + [vC(i) for i in range(184, len(B))]
json.dump({"anchors": [[round(a, 4), round(b, 4)] for a, b in anchors], "beats": [round(b, 4) for b in beats if b <= STOPv + .01],
           "stop": round(STOPv, 4), "end": END}, open(here / "timing.json", "w"), indent=1)
print(f"groove in {G0:.2f}s · tape stop {TS:.2f}s · hymn {SC:.2f}s · drop {D:.2f}s · stop {STOPv:.2f}s · end {END:.2f}s")
