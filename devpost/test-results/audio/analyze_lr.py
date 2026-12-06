"""Measure left/right level of each sound event in a loopback WAV.
Usage: python analyze_lr.py file.wav [threshold_db=-50]
Prints one line per event: start s, length s, L dBFS, R dBFS, L minus R dB, and a verdict."""
import sys
import numpy as np
import soundfile as sf

path = sys.argv[1]
thr_db = float(sys.argv[2]) if len(sys.argv) > 2 else -50.0
x, rate = sf.read(path, always_2d=True)
if x.shape[1] < 2:
    print("mono file: no left/right information"); sys.exit(1)
L, R = x[:, 0], x[:, 1]
win = int(rate * 0.02)
n = len(L) // win
def rms_blocks(v):
    return np.sqrt(np.mean(v[: n * win].reshape(n, win) ** 2, axis=1) + 1e-20)
el, er = rms_blocks(L), rms_blocks(R)
env = np.maximum(el, er)
on = 20 * np.log10(env) > thr_db
print(f"file {path}: {len(L) / rate:.2f} s, {rate} Hz, {x.shape[1]} ch; peak L {20*np.log10(np.max(np.abs(L))+1e-20):.1f} dBFS, peak R {20*np.log10(np.max(np.abs(R))+1e-20):.1f} dBFS")
events, i = [], 0
while i < n:
    if on[i]:
        j = i
        gap = 0
        while j < n and (on[j] or gap < 10):   # bridge gaps under 0.2 s
            gap = 0 if on[j] else gap + 1
            j += 1
        events.append((i, j - gap))
        i = j
    else:
        i += 1
if not events:
    print(f"no event above {thr_db} dBFS (is the preview sound on, and is anything playing?)")
for a, b in events:
    seg_l, seg_r = L[a * win : b * win], R[a * win : b * win]
    dl = 20 * np.log10(np.sqrt(np.mean(seg_l ** 2)) + 1e-20)
    dr = 20 * np.log10(np.sqrt(np.mean(seg_r ** 2)) + 1e-20)
    d = dl - dr
    side = "LEFT louder" if d > 1.5 else "RIGHT louder" if d < -1.5 else "centred"
    # Time offset between the channels (matters when two players carry L and R): peak of the cross-correlation, +/- 20 ms.
    lag_txt = ""
    if min(dl, dr) > -70:
        m = int(rate * 0.02)
        n2 = min(len(seg_l), int(rate * 0.5))
        sl, sr = seg_l[:n2] - np.mean(seg_l[:n2]), seg_r[:n2] - np.mean(seg_r[:n2])
        lags = range(-m, m + 1, 2)
        best = max(lags, key=lambda k: float(np.dot(sl[max(0, k):n2 + min(0, k)], sr[max(0, -k):n2 - max(0, k)])))
        lag_txt = f", R lags L by {-best * 1000 / rate:+.2f} ms"
    print(f"event at {a * win / rate:6.2f} s, {(b - a) * win / rate:5.2f} s long: L {dl:6.1f} dBFS, R {dr:6.1f} dBFS, L-R {d:+5.1f} dB -> {side}{lag_txt}")
