"""Cuts the music bed and maps the film's scene changes onto its beats.

Track: "Stomp Groove Main" from Pixabay (pixabay.com/music/upbeat-stomp-groove-main-93728),
under the Pixabay Content License. 123 BPM, one bar is about 1.93s.

The edit: the track's opening runs for 15 bars, then cuts on a downbeat into its
breakdown (85.2s), which builds back up and stops dead at about 92.5s. The breakdown
sits under "Every Sunday, remembered."; the stop lands as "Selah '26" appears.

Writes music/bed.wav (40s) and music/timing.json, which render.mjs reads:
  anchors  [stage time, video time] pairs; stage time is warped linearly between them
  beats    beat times in video time, for the on-beat pulses

Needs: pip install librosa; ffmpeg on PATH.   Run: python3 music/score.py
"""
import json, subprocess, pathlib
import numpy as np, librosa

here = pathlib.Path(__file__).parent
src = here / "stomp-groove-main.mp3"
# Not committed: the Pixabay licence doesn't allow passing the file on as-is, so fetch it here.
if not src.exists():
    import urllib.request
    req = urllib.request.Request("https://cdn.pixabay.com/download/audio/2022/03/15/audio_ac9d7c8402.mp3", headers={"User-Agent": "Mozilla/5.0", "Referer": "https://pixabay.com/"})
    src.write_bytes(urllib.request.urlopen(req).read())
END = 40.0

y, sr = librosa.load(src, sr=22050)  # the rate the beat grid was checked at
_, B = librosa.beat.beat_track(y=y, sr=sr, units="time")
B = list(B)
B.append(B[-1] + np.mean(np.diff(B[-8:])))  # beat 191, the last hit before the stop
JOIN_A, JOIN_B, STOP = 60, 176, 92.62        # both joins are downbeats (index % 4 == 0)

V2 = B[JOIN_A] - B[0]                         # video time of the cut into the breakdown
vbeats = [b - B[0] for b in B[:JOIN_A]] + [b - B[JOIN_B] + V2 for b in B[JOIN_B:]]
stop_v = V2 + STOP - B[JOIN_B]

def vb(k):
    """Video time of beat k (fractional k allowed). k >= JOIN_A counts on in the second segment."""
    i = int(np.floor(k)); f = k - i
    return vbeats[i] + f * (vbeats[i + 1] - vbeats[i]) if f else vbeats[i]

seg = lambda k: k - JOIN_B + JOIN_A           # beat index of the second segment in vbeats
anchors = [
    (0, 0),
    (3.3, vb(8)),                             # s1 → s2 on bar 2
    (4.05, vb(10)), (4.87, vb(12)), (5.69, vb(14)),  # list steps every two beats
    (6.95, vb(16)),                           # → CRT on bar 4
    (9.15, vb(20)),                           # PRESS START on bar 5
    (11.3, vb(24)),                           # flash through the glass on bar 6
    (13.35, vb(28)),                          # quiz card on bar 7
    (14.65, vb(30)),                          # the tap, on the beat
    (15.35, vb(32)),                          # song card on bar 8
    (17.65, vb(36)),                          # stamp cloud on bar 9
    (18.0, vb(37)), (20.04, vb(41.5)),        # words every 1.5 beats
    (21.75, vb(44)),                          # verse on bar 11
    (25.3, vb(52)),                           # team on bar 13
    (28.85, V2),                              # "Every Sunday, remembered." on the breakdown
    (32.15, vb(seg(184))),                    # teaser cards as it builds back
    (35.1, vb(seg(190))),                     # mark swells on the second-to-last beat
    (35.75, stop_v),                          # "Selah '26" as the music stops
    (40.0, END),
]

def ff(*a): subprocess.run(["ffmpeg", "-v", "error", "-y", *a], check=True)
tmp = here / "_tmp"; tmp.mkdir(exist_ok=True)
ff("-ss", f"{B[0]:.4f}", "-to", f"{B[JOIN_A]:.4f}", "-i", str(src), "-af", "afade=t=out:st=%.4f:d=0.012" % (V2 - 0.012), "-ar", "44100", "-ac", "2", str(tmp / "a.wav"))
ff("-ss", f"{B[JOIN_B]:.4f}", "-to", f"{STOP:.4f}", "-i", str(src), "-af", "afade=t=in:d=0.008", "-ar", "44100", "-ac", "2", str(tmp / "b.wav"))
# a soft ring after the stop, so the logo doesn't sit in dead air
ff("-ss", f"{STOP - .5:.4f}", "-to", f"{STOP:.4f}", "-i", str(src), "-af", "apad=pad_dur=3,aecho=0.8:0.9:180|360|620|950|1400|1900:0.5|0.38|0.27|0.18|0.11|0.06,afade=t=in:d=0.05,afade=t=out:st=0.6:d=2.8,volume=0.55", "-ar", "44100", "-ac", "2", str(tmp / "tail.wav"))
ff("-i", str(tmp / "a.wav"), "-i", str(tmp / "b.wav"), "-filter_complex", "[0][1]concat=n=2:v=0:a=1", str(tmp / "ab.wav"))
ff("-i", str(tmp / "ab.wav"), "-i", str(tmp / "tail.wav"), "-filter_complex",
   f"[1]adelay={int((stop_v - .5) * 1000)}|{int((stop_v - .5) * 1000)}[t];[0][t]amix=inputs=2:normalize=0,apad,atrim=0:{END},afade=t=in:d=0.02,volume=0.88,alimiter=limit=0.95",
   str(here / "bed.wav"))
for f in tmp.iterdir(): f.unlink()
tmp.rmdir()

json.dump({"anchors": [[round(a, 4), round(b, 4)] for a, b in anchors], "beats": [round(b, 4) for b in vbeats if b <= stop_v + .01], "stop": round(stop_v, 4)},
          open(here / "timing.json", "w"), indent=1)
print("join at %.3fs, stop at %.3fs" % (V2, stop_v))
for a, b in anchors: print("  stage %6.2f -> video %6.3f" % (a, b))
