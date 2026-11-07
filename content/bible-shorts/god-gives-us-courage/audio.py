"""Builds soundtrack.wav for "God Gives Us Courage" (15s, 44.1 kHz stereo).

Original music + cartoon sound effects, all synthesised here so the timing
matches animation.html frame-for-frame. Needs only numpy.
Run:  python3 audio.py
"""
import wave
import numpy as np

SR = 44100
DUR = 15.0
N = int(SR * DUR)
L = np.zeros(N)
R = np.zeros(N)
rng = np.random.default_rng(7)


# ------------------------------------------------------------------ helpers
def tt(d):
    return np.arange(int(d * SR)) / SR


def note(name):
    names = {'C': -9, 'C#': -8, 'D': -7, 'D#': -6, 'E': -5, 'F': -4, 'F#': -3,
             'G': -2, 'G#': -1, 'A': 0, 'A#': 1, 'B': 2}
    n, o = name[:-1], int(name[-1])
    return 440.0 * 2 ** ((names[n] + (o - 4) * 12) / 12)


def add(sig, t0, gain=1.0, pan=0.0):
    i0 = int(t0 * SR)
    if i0 < 0:
        sig = sig[-i0:]
        i0 = 0
    n = min(len(sig), N - i0)
    if n <= 0:
        return
    a = (pan + 1) * np.pi / 4
    L[i0:i0 + n] += sig[:n] * gain * np.cos(a) * 1.414
    R[i0:i0 + n] += sig[:n] * gain * np.sin(a) * 1.414


def add_st(sig, t0, gain, pan_arr):
    """add with a per-sample pan curve"""
    i0 = int(t0 * SR)
    n = min(len(sig), N - i0)
    a = (np.clip(pan_arr[:n], -1, 1) + 1) * np.pi / 4
    L[i0:i0 + n] += sig[:n] * gain * np.cos(a) * 1.414
    R[i0:i0 + n] += sig[:n] * gain * np.sin(a) * 1.414


def saw(freq, d):
    f = np.broadcast_to(np.asarray(freq, float), (int(d * SR),))
    ph = np.cumsum(f / SR)
    return 2 * (ph % 1.0) - 1


def sine(freq, d, ph0=0.0):
    f = np.broadcast_to(np.asarray(freq, float), (int(d * SR),))
    return np.sin(2 * np.pi * np.cumsum(f / SR) + ph0)


def lowpass(x, fc):
    """one-pole low-pass; fc may be a scalar or a per-sample array"""
    fc = np.broadcast_to(np.asarray(fc, float), x.shape)
    a = np.exp(-2 * np.pi * fc / SR)
    y = np.empty_like(x)
    s = 0.0
    for i in range(len(x)):
        s = (1 - a[i]) * x[i] + a[i] * s
        y[i] = s
    return y


def highpass(x, fc):
    return x - lowpass(x, fc)


def bandpass(x, fc, q):
    """RBJ band-pass biquad, fc may vary per sample"""
    fc = np.broadcast_to(np.asarray(fc, float), x.shape)
    w0 = 2 * np.pi * np.clip(fc, 20, SR * 0.45) / SR
    alpha = np.sin(w0) / (2 * q)
    a0 = 1 + alpha
    b0 = alpha / a0
    a1 = -2 * np.cos(w0) / a0
    a2 = (1 - alpha) / a0
    y = np.empty_like(x)
    x1 = x2 = y1 = y2 = 0.0
    for i in range(len(x)):
        yi = b0[i] * x[i] - b0[i] * x2 - a1[i] * y1 - a2[i] * y2
        x2, x1 = x1, x[i]
        y2, y1 = y1, yi
        y[i] = yi
    return y


def env_ad(d, a, decay_t, curve=1.0):
    t = tt(d)
    e = np.where(t < a, t / max(a, 1e-4), np.exp(-(t - a) / decay_t))
    return e ** curve


def fade(sig, fin=0.005, fout=0.02):
    n = len(sig)
    i = int(fin * SR)
    o = int(fout * SR)
    if i:
        sig[:i] *= np.linspace(0, 1, i)
    if o:
        sig[-o:] *= np.linspace(1, 0, o)
    return sig


def noise(d):
    return rng.uniform(-1, 1, int(d * SR))


def pluck(freq, d, bright=0.6, decay=0.996):
    """Karplus-Strong plucked string"""
    n = int(d * SR)
    p = max(2, int(SR / freq))
    buf = rng.uniform(-1, 1, p)
    for _ in range(int((1 - bright) * 4)):
        buf = 0.5 * (buf + np.roll(buf, 1))
    out = np.empty(n)
    b = list(buf)
    for i in range(n):
        j = i % p
        v = b[j]
        out[i] = v
        b[j] = decay * 0.5 * (v + b[(j + 1) % p])
    return fade(out, 0.001, 0.05)


def bell(freq, d, gain=1.0):
    t = tt(d)
    parts = [(1, 1.0, 1.4), (2.76, 0.45, 0.6), (5.4, 0.25, 0.35), (8.93, 0.12, 0.2)]
    s = sum(a * np.exp(-t / dec) * np.sin(2 * np.pi * freq * m * t) for m, a, dec in parts)
    return fade(s * gain, 0.002, 0.05)


def timpani(freq, d=1.4):
    t = tt(d)
    f = freq * (1 + 0.15 * np.exp(-t / 0.05))
    s = sine(f, d) * np.exp(-t / 0.45) + 0.3 * sine(f * 1.5, d) * np.exp(-t / 0.25)
    s += lowpass(noise(d), 900) * np.exp(-t / 0.03) * 1.5
    return fade(s, 0.001, 0.1)


def boom(d=1.6, f0=90, f1=38, tau=0.6):
    t = tt(d)
    f = f1 + (f0 - f1) * np.exp(-t / 0.12)
    s = sine(f, d) * np.exp(-t / tau)
    s += lowpass(noise(d), 260) * np.exp(-t / 0.35) * 2.2
    return np.tanh(fade(s, 0.001, 0.2) * 1.6)


def brass(freqs, d, bright=2200, a=0.03, dec=0.5):
    t = tt(d)
    e = np.minimum(t / a, 1) * np.exp(-np.maximum(t - a, 0) / dec)
    s = sum(saw(f * (1 + dt), d) for f in freqs for dt in (-0.004, 0.0, 0.005))
    s = lowpass(s, 300 + bright * e)
    return fade(s * e / (len(freqs) * 3), 0.005, 0.08)


def formant(src, vowel_from, vowel_to=None, morph=None):
    V = {'a': [(750, 8), (1150, 10), (2500, 12)], 'o': [(500, 8), (850, 9), (2400, 12)],
         'u': [(350, 7), (650, 8), (2300, 12)], 'e': [(450, 8), (1900, 12), (2600, 12)]}
    out = np.zeros_like(src)
    va = V[vowel_from]
    vb = V[vowel_to or vowel_from]
    m = np.zeros_like(src) if morph is None else morph
    for (fa, qa), (fb, qb), g in zip(va, vb, (1.0, 0.6, 0.25)):
        out += g * bandpass(src, fa + (fb - fa) * m, (qa + qb) / 2)
    return out


# ------------------------------------------------------------- 0–3s  GOLIATH
# low ominous drone
d = 3.2
t = tt(d)
drone = saw(note('D2'), d) + 0.7 * saw(note('A2') * 1.003, d) + 0.5 * saw(note('D1'), d)
drone = lowpass(drone, 380) * np.minimum(t / 0.3, 1) * (1 - np.clip((t - 2.8) / 0.4, 0, 1))
add(drone, 0.0, 0.16)
add(timpani(note('D2')), 0.0, 0.55)
add(timpani(note('D2')), 1.25, 0.3)
add(timpani(note('A1')), 1.95, 0.35)
add(timpani(note('D2')), 2.6, 0.3)
# stinger as he starts to shout
add(brass([note('D3'), note('F3'), note('A3'), note('D2')], 1.2, bright=1600, dec=0.6), 0.45, 0.42)
add(boom(1.4, 80, 40, 0.5), 0.45, 0.55)
# the giant's roar: a growly formant "voice" that flaps with his mouth
d = 2.1
t = tt(d)
f0 = 72 + 10 * np.sin(2 * np.pi * 1.3 * t) - 8 * t + 3 * np.sin(2 * np.pi * 23 * t)
src = saw(f0, d) + 0.35 * noise(d)
syl = np.abs(np.sin(t * np.pi * 3.9)) ** 0.7
morph = 0.5 + 0.5 * np.sin(t * np.pi * 3.9 * 0.5)
roar = formant(src, 'a', 'o', morph) * (0.35 + 0.65 * syl)
roar = np.tanh(roar * 3.0) * np.minimum(t / 0.05, 1) * np.clip((d - t) / 0.25, 0, 1)
sub = sine(f0 * 0.5, d) * 0.4 * syl
add(roar + sub, 0.48, 0.42)
# ground rumble while he shouts
d = 2.3
t = tt(d)
rum = lowpass(noise(d), 120) * 6 * np.minimum(t / 0.1, 1) * np.clip((d - t) / 0.6, 0, 1)
add(rum, 0.45, 0.25)
# speech-bubble pop
add(fade(sine(np.linspace(500, 1100, int(0.08 * SR)), 0.08) * np.exp(-tt(0.08) / 0.03)), 0.42, 0.25)

# ------------------------------------------------------- 3–7s  DAVID STEPS UP
# transition whoosh
d = 0.35
t = tt(d)
add(bandpass(noise(d), np.linspace(400, 2400, len(t)), 1.2) * np.sin(np.pi * t / d), 2.82, 0.5)
# playful pizzicato tune (D major)
mel = ['D4', 'F#4', 'A4', 'F#4', 'G4', 'B4', 'D5', 'B4', 'A4', 'F#4', 'D4', 'E4']
for i, nm in enumerate(mel):
    add(pluck(note(nm), 0.6, 0.7, 0.995), 3.05 + i * 0.21, 0.42, pan=0.25)
for i, nm in enumerate(['D3', 'A2', 'G2', 'A2', 'D3', 'A2']):
    add(pluck(note(nm), 0.8, 0.4, 0.996), 3.05 + i * 0.42, 0.5, pan=-0.2)
# footsteps matched to the walk cycle in the animation


def david_x(tm):
    p = min(max((tm - 3.0) / 2.55, 0), 1)
    return -110 + 440 * (1 - (1 - p) ** 1.6)


last = None
for k in range(int(3.0 * 1000), int(5.55 * 1000)):
    tm = k / 1000
    step = int(((david_x(tm) + 110) / 52))
    if last is not None and step != last:
        d = 0.06
        tap = bandpass(noise(d), 1800, 2.0) * np.exp(-tt(d) / 0.012)
        add(tap, tm, 0.35, pan=-0.3)
    last = step
# Goliath laughing "ho-ho-ho"
d = 2.0
t = tt(d)
f0 = 105 - 12 * t
lsrc = saw(f0, d) + 0.2 * noise(d)
pulses = np.abs(np.sin((t + 3.6) * 15)) ** 2
laugh = np.tanh(formant(lsrc, 'o') * 2.5) * pulses * np.clip(t / 0.1, 0, 1) * np.clip((d - t) / 0.3, 0, 1)
add(laugh, 3.6, 0.3, pan=0.3)
# David stops — curious suspense: tremolo strings
d = 1.5
t = tt(d)
trem = sum(saw(note(n) * (1 + dt), d) for n in ('D3', 'F3', 'A3') for dt in (-0.003, 0.004))
trem = lowpass(trem, 900) * (0.55 + 0.45 * np.sin(2 * np.pi * 11 * t)) * (0.45 + 0.55 * t / d) / 6
add(fade(trem, 0.08, 0.05), 5.5, 0.6)
add(pluck(note('A5'), 0.5, 0.9, 0.99), 5.5, 0.25, pan=0.2)
# the stone glints
add(bell(note('E7'), 0.8, 0.5) + bell(note('B7'), 0.8, 0.25), 6.42, 0.35, pan=-0.2)
# snare roll + riser into the swing
d = 0.45
t = tt(d)
roll = bandpass(noise(d), 2500, 0.8) * (0.5 + 0.5 * np.sin(2 * np.pi * 28 * t) ** 2) * (t / d) ** 1.5
add(roll, 6.55, 0.5)
add(bandpass(noise(0.5), np.linspace(300, 3000, int(0.5 * SR)), 1.5) * np.linspace(0, 1, int(0.5 * SR)) ** 2, 6.5, 0.4)

# ------------------------------------------------------- 7–8.45s  THE SWING
# sling whirl: one whoosh per revolution, getting faster, panning around
d = 1.3
t = tt(d)
theta = 2 * np.pi * (1.8 * t + 1.7 * t * t) - np.pi * 0.5
speed = 1.8 + 3.4 * t
wenv = (0.5 + 0.5 * np.cos(theta - 0.4)) ** 3
whirl = bandpass(noise(d), 500 + 260 * speed + 900 * wenv, 1.4) * (0.3 + wenv) * np.minimum(t / 0.1, 1)
add_st(whirl, 7.0, 0.85, 0.6 * np.cos(theta))
# taiko drums
for i in range(11):
    tm = 7.0 + i * 0.125
    if tm > 8.25:
        break
    g = 0.25 + 0.35 * i / 10
    add(timpani(note('D2') if i % 2 == 0 else note('A2'), 0.5), tm, g)
# rising strings
d = 1.35
t = tt(d)
rise = sum(saw(note(n) * 2 ** (t * 0.6 / 12) * (1 + dt), d) for n in ('D3', 'A3', 'D4', 'F4') for dt in (-0.004, 0.005))
add(fade(lowpass(rise, 500 + 1800 * t / d) * (0.2 + 0.8 * t / d) / 8, 0.1, 0.05), 7.0, 0.4)
# release "fwip"
d = 0.22
t = tt(d)
add(bandpass(noise(d), np.linspace(900, 5000, len(t)), 2.0) * np.sin(np.pi * t / d) ** 0.5, 8.26, 0.75, pan=0.4)

# ------------------------------------------------------- 8.45–10.15s  BONK!
# stone whistling through the air
d = 0.55
t = tt(d)
add(fade(sine(2200 - 900 * t / d, d) * (t / d) * 0.6 + bandpass(noise(d), 3000, 3) * (t / d) * 0.6, 0.02, 0.01), 8.45, 0.3, pan=-0.3)
# BONK + bronze-helmet clang
d = 0.5
t = tt(d)
bonk = sine(620 * np.exp(-t / 0.08) + 220, d) * np.exp(-t / 0.12)
bonk += bandpass(noise(d), 2500, 1.0) * np.exp(-t / 0.01) * 2
add(fade(bonk, 0.0005, 0.05), 9.0, 0.8)
t = tt(1.4)
clang = sum(a * np.exp(-t / dec) * np.sin(2 * np.pi * f * t) for f, a, dec in
            ((523, 1.0, 0.6), (1361, 0.6, 0.4), (2214, 0.4, 0.3), (3107, 0.25, 0.2), (4400, 0.15, 0.1)))
add(fade(clang, 0.0005, 0.1), 9.0, 0.35)
add(boom(0.8, 140, 60, 0.18), 9.0, 0.45)
# dizzy wobble whistle + twinkles
d = 0.6
t = tt(d)
add(fade(sine(900 * (1 - 0.35 * t / d) * (1 + 0.12 * np.sin(2 * np.pi * 9 * t)), d) * 0.5, 0.02, 0.08), 9.15, 0.28, pan=0.2)
for i, nm in enumerate(['E6', 'C6', 'A5', 'E6', 'C6']):
    add(bell(note(nm), 0.5, 0.5), 9.18 + i * 0.1, 0.12, pan=-0.6 + i * 0.3)
# falling slide whistle
d = 0.5
t = tt(d)
add(fade(sine(1400 * (0.18 ** (t / d)), d) * 0.6, 0.02, 0.05), 9.66, 0.3)

# ----------------------------------------------------- 10.15–11s  THUD! + YAY
add(boom(2.0, 95, 34, 0.75), 10.18, 1.0)
d = 1.2
t = tt(d)
add(lowpass(noise(d), 500) * np.exp(-t / 0.45) * 2.5, 10.18, 0.35)
add(brass([note('D4'), note('F#4'), note('A4'), note('D3')], 0.7, bright=2600, dec=0.35), 10.45, 0.5)
add(timpani(note('D2'), 0.8), 10.45, 0.4)
# little lamb "baa"


def baa(d=0.45, f=380):
    t = tt(d)
    f0 = f * (1 + 0.05 * np.sin(2 * np.pi * 7 * t)) * (1 - 0.08 * t / d)
    src = saw(f0, d) * (0.6 + 0.4 * np.sin(2 * np.pi * 14 * t))
    s = formant(src, 'e', 'a', np.clip(t / (d * 0.5), 0, 1))
    return fade(np.tanh(s * 2) * np.minimum(t / 0.03, 1) * np.clip((d - t) / 0.15, 0, 1), 0.005, 0.05)


add(baa(0.35, 420), 10.5, 0.18, pan=-0.5)

# ------------------------------------------------- 11–15s  WITH GOD I CAN BE BRAVE
# heavenly harp glissando
arp = ['D4', 'F#4', 'A4', 'D5', 'F#5', 'A5', 'D6', 'F#6', 'A6', 'D7']
for i, nm in enumerate(arp):
    add(pluck(note(nm), 1.2, 0.8, 0.997), 11.0 + i * 0.055, 0.22, pan=-0.6 + i * 0.13)
# warm pad + soft "aah" choir
d = 4.0
t = tt(d)
padsrc = sum(saw(note(n) * (1 + dt), d) for n in ('D3', 'A3', 'D4', 'F#4', 'A4') for dt in (-0.005, 0.0, 0.006))
pad = lowpass(padsrc, 1400) / 15
choir = formant(padsrc, 'a') / 6
penv = np.minimum(t / 0.6, 1) * np.clip((d - t) / 0.7, 0, 1)
add((pad + choir * 0.8) * penv, 11.0, 0.38)
d = 4.0
t = tt(d)
bass = sine(note('D2'), d) * np.minimum(t / 0.3, 1) * np.clip((d - t) / 0.7, 0, 1)
add(bass, 11.0, 0.22)
# bubble pop + lamb
add(fade(sine(np.linspace(500, 1200, int(0.08 * SR)), 0.08) * np.exp(-tt(0.08) / 0.03)), 11.2, 0.25)
add(baa(0.5, 400), 11.62, 0.22, pan=-0.6)
# soft marimba-like blips under "With God, I can be brave!"
for tm, nm in zip([11.3, 11.48, 11.7, 11.82, 11.95, 12.12], ['A4', 'D5', 'F#4', 'A4', 'B4', 'D5']):
    tb = tt(0.4)
    add(fade(sine(note(nm), 0.4) * np.exp(-tb / 0.12) + 0.3 * sine(note(nm) * 4, 0.4) * np.exp(-tb / 0.03)), tm, 0.22, pan=0.1)
# bell melody under the key message
for tm, nm, g in zip([12.95, 13.05, 13.15, 13.35, 13.5, 13.8, 13.92, 14.04, 14.14, 14.24],
                     ['A5', 'B5', 'C#6', 'D6', 'F#6', 'E6', 'D6', 'C#6', 'B5', 'D6'],
                     [.2, .2, .2, .32, .36, .2, .2, .2, .2, .32]):
    add(bell(note(nm), 1.4), tm, g, pan=0.2)
add(brass([note('D4'), note('F#4'), note('A4')], 0.9, bright=1800, dec=0.6), 13.35, 0.25)
# shine sweep shimmer
d = 0.6
t = tt(d)
add(bandpass(noise(d), np.linspace(3000, 9000, len(t)), 3) * np.sin(np.pi * t / d), 13.75, 0.3)
add(bell(note('D7'), 1.0, 0.6) + bell(note('A6'), 1.0, 0.4), 14.24, 0.15)
# gentle wind bed under the outdoor scenes
d = 8.0
t = tt(d)
wind = lowpass(noise(d), 400) * (0.6 + 0.4 * np.sin(2 * np.pi * 0.3 * t)) * 3
add(fade(wind, 0.5, 0.5), 3.0, 0.05)

# ------------------------------------------------------------- master
mix = np.stack([L, R], axis=1)
mix = np.tanh(mix * 1.1) / np.tanh(1.1)
tail = int(0.25 * SR)
mix[-tail:] *= np.linspace(1, 0, tail)[:, None] ** 1.5
mix *= 0.6 / np.max(np.abs(mix))  # ≈ -14 LUFS, leaves headroom for a voice-over
pcm = (mix * 32767).astype(np.int16)
with wave.open('soundtrack.wav', 'wb') as w:
    w.setnchannels(2)
    w.setsampwidth(2)
    w.setframerate(SR)
    w.writeframes(pcm.tobytes())
print('soundtrack.wav written', pcm.shape[0] / SR, 's')
