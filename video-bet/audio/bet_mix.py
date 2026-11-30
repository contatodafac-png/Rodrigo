# 10 s sound for the bet hook test: sneaky pizzicato + brush groove under the voice, coin sounds on "perder",
# a whoosh into the flash, a sting + timpani hit on "perceber". Voice untouched, music ducked under speech.
import sys, json
import numpy as np
from dsp import SR, ns, tt, rng, lp, hp, bp, place, read_wav, write_wav, fades, integrated
from instruments import pluck, glock, snare, cymbal, timpani, brush, pad, m2f

DUR = 10.0; N = ns(DUR)
base = sys.argv[1]
voice, _sr = read_wav(f"{base}/voice.wav")
voice = voice.mean(0)
words = json.load(open(f"{base}/words.json"))
r = rng(7)
mus = np.zeros((2, N)); fx = np.zeros((2, N))
BPM = 112; beat = 60 / BPM
T_BET, T_PERDER, T_PROB, T_PERC = 1.271, 4.068, 6.04, 7.95
# sneaky minor pizzicato bass line (D minor), stops for the hit on "perceber"
line = [50, 53, 57, 53, 50, 53, 56, 57, 50, 53, 57, 60, 58, 57, 55, 53]
for k in range(int(T_PERC / (beat / 2))):
    t = k * beat / 2
    if t >= T_PERC - 0.05: break
    m = line[k % 16] - 12
    place(mus, pluck(m2f(m), 0.75 if k % 2 == 0 else 0.5, r, dur=0.5, bright=0.35), t)
    if k % 2 == 1: place(mus, brush(0.35, r, dur=0.25), t, 0.6)
    if k % 4 == 2: place(mus, snare(0.25, r, dur=0.2, snappy=0.4), t, 0.5)
# little glock motif on "bét" (money!)
for i, m in enumerate([81, 84, 88]): place(fx, glock(m2f(m), 0.5, r, dur=1.0), T_BET - 0.02 + i * 0.07, 0.8)
# whoosh into the flash at 1.87 s
w = bp(r.standard_normal(ns(0.45)), 500, 4000) * np.linspace(0, 1, ns(0.45)) ** 2
place(fx, fades(w * 0.5, 0.01, 0.02), 56 / 30 - 0.42)
# coins on "perder": a cash-register ding + scattered coin clinks
place(fx, glock(m2f(88), 0.9, r, dur=1.2), T_PERDER, 1.0)
place(fx, glock(m2f(95), 0.6, r, dur=1.0), T_PERDER + 0.06, 0.8)
for i in range(14):
    t = T_PERDER + 0.05 + r.uniform(0, 0.9); f0 = r.uniform(2400, 4200)
    tt_ = tt(0.18); c = np.sin(2 * np.pi * f0 * tt_) * np.exp(-tt_ / 0.03) + 0.5 * np.sin(2 * np.pi * f0 * 1.51 * tt_) * np.exp(-tt_ / 0.02)
    place(fx, c * 0.18, t, 1.0)
# sad trombone-ish drop under "dinheiro": low pluck bend down
place(fx, timpani(m2f(38), 0.5, r, dur=1.0), T_PERDER + 0.02, 0.6)
# tension: pad swell under "seu único problema"
place(mus, pad([m2f(62), m2f(65), m2f(69)], 1.9, 0.35, r, att=0.6, rel=0.5), T_PROB - 0.7, 0.8)
# the hit on "perceber": timpani + cymbal + low brass-ish stab via pad
place(fx, timpani(m2f(38), 1.0, r, dur=2.0), T_PERC - 0.01, 1.2)
place(fx, cymbal(0.7, r, dur=2.0), T_PERC, 0.8)
place(mus, pad([m2f(50), m2f(53), m2f(56), m2f(62)], 1.8, 0.8, r, att=0.01, rel=1.2, warm=1400), T_PERC, 1.0)
# duck music under speech
duck = np.ones(N)
for wd in words:
    a, b = ns(wd["s"] - 0.05), ns(wd["e"] + 0.15)
    duck[max(0, a):min(N, b)] = 10 ** (-7 / 20)
duck = np.convolve(duck, np.ones(ns(0.08)) / ns(0.08), mode="same")
mus *= duck
def lvl(x, target):
    m = np.sqrt(np.mean(x ** 2) + 1e-12); return x * (10 ** (target / 20) / m)
v = np.zeros(N); v[:min(N, len(voice))] = voice[:N]
out = np.vstack([v, v]) + lvl(mus, -27) + lvl(fx, -27)
out /= max(1.0, np.abs(out).max() / 0.95)
write_wav(f"{base}/mix.wav", out)
print("ok", out.shape)
