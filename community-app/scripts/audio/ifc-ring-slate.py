"""The Indie Film Collective ringtone "Slate" (MSG-004; chosen by the owner, Dec 22, 2026), made from sine waves and noise:
original, no recording and nothing licensed. A clapperboard snap, then seven wooden notes, one per syllable of "Indie Film
Collective". One round is 4.2 seconds and repeats without a gap.

  python3 scripts/audio/ifc-ring-slate.py ring.wav      (needs numpy)
  ffmpeg -i ring.wav -c:a libmp3lame -b:a 96k -ac 1 -map_metadata -1 public/audio/calls/ifc-ring-slate-v1.mp3

A changed sound gets a new file name (v2), so no browser keeps the old one. The app plays it from
src/features/messenger/ringSound.ts, which cuts off the silence an MP3 adds at each end.
"""
import sys
import wave
import numpy as np

SR = 44100
SECONDS = 4.2
rng = np.random.default_rng(7)


def hz(note):
    return 440 * 2 ** ((note - 69) / 12)


def time(seconds):
    return np.arange(int(SR * seconds)) / SR


def add(out, at, sound, gain=1.0):
    i = int(at * SR)
    n = min(len(sound), len(out) - i)
    if n > 0:
        out[i:i + n] += gain * sound[:n]


def noise(n, low, high):
    spectrum = np.fft.rfft(rng.standard_normal(n))
    freq = np.fft.rfftfreq(n, 1 / SR)
    spectrum[(freq < low) | (freq > high)] = 0
    x = np.fft.irfft(spectrum, n)
    return x / np.abs(x).max()


def slate():
    """Two wooden sticks meeting: a bright crack, a woody body, a tiny room tail."""
    t = time(.32)
    x = noise(len(t), 1200, 7500) * np.exp(-t * 130)
    for h, a, d in ((720, .7, 45), (1130, .6, 55), (1890, .35, 75)):
        x += a * np.sin(2 * np.pi * h * t) * np.exp(-t * d)
    return x + .16 * noise(len(t), 500, 4500) * np.exp(-t * 17)


def mallet(note, seconds=.9):
    t = time(seconds)
    w = hz(note)
    return np.minimum(1, t / .002) * (np.sin(2 * np.pi * w * t) * np.exp(-t * 5.5) + .32 * np.sin(2 * np.pi * 3.93 * w * t) * np.exp(-t * 17)
                                      + .1 * np.sin(2 * np.pi * 9.5 * w * t) * np.exp(-t * 42))


def room(x, mix):
    out = x.copy()
    for delay, gain in ((.031, .5), (.047, .42), (.071, .33), (.103, .25), (.149, .17), (.211, .1)):
        n = int(delay * SR)
        out[n:] += mix * gain * x[:-n]
    return out


BEAT = .185
START = .38
x = np.zeros(int(SR * SECONDS))
add(x, 0, slate())
for note, beat in zip([67, 71, 74, 72, 76, 74, 79], [0, 1, 2, 4, 5, 6, 7]):  # In-die Film, Col-lec-tive
    add(x, START + beat * BEAT, mallet(note), .62)
    add(x, START + beat * BEAT, mallet(note - 12), .26)
for note, beat in ((43, 0), (48, 4), (55, 7)):
    add(x, START + beat * BEAT, mallet(note, 1.4), .4)
for note, beat in ((79, 10), (83, 11), (86, 12)):
    add(x, START + beat * BEAT, mallet(note), .34)
x = room(x, .35)
x = np.tanh(1.25 * x / np.abs(x).max()) * .62 / np.tanh(1.25)
fade = int(.02 * SR)
x[-fade:] *= np.linspace(1, 0, fade)
with wave.open(sys.argv[1], 'wb') as w:
    w.setparams((1, 2, SR, 0, 'NONE', ''))
    w.writeframes((x * 32767).astype('<i2').tobytes())
