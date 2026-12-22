"""Voice a film. Each line is spoken separately so scenes can be cut to it.

    python kit/voice.py film/script.json film/ --model kokoro-v1.0.onnx --voices voices-v1.0.bin

Writes voice.json (when every line starts and ends), captions.vtt and voice.wav.
Mix: rumble removed, mud eased, presence lifted, gentle compression, room tail,
then a soft music bed that ducks under the voice, mastered to -16 LUFS.
"""
import argparse, json, subprocess, sys
from pathlib import Path
import numpy as np, soundfile as sf
from kokoro_onnx import Kokoro
SR = 24000


def trim(x, th=0.006, pad=0.035):
    i = np.flatnonzero(np.abs(x) > th); p = int(pad * SR)
    return x[max(0, i[0] - p): i[-1] + 2 * p]


def level(x, target=0.085):
    win = SR // 20; n = len(x) // win; r = np.sqrt((x[: n * win].reshape(n, win) ** 2).mean(1)); r = np.sqrt((r[r > r.max() * 0.15] ** 2).mean())
    return x * (target / r)


def tone(f, d, a=0.01, dec=1.2, harm=(1, .28, .1)):
    t = np.arange(int(d * SR)) / SR; y = sum(h * np.sin(2 * np.pi * f * (k + 1) * t) * np.exp(-t * dec * (1 + k)) for k, h in enumerate(harm))
    return y * np.minimum(1, t / a)


def music(total, seed=3):
    """Warm chords, sparse felt keys, soft pulse. Generated, so nothing to license."""
    rng = np.random.default_rng(seed); n = int(total * SR) + SR; L, R = np.zeros(n), np.zeros(n); bar = 60 / 84 * 4
    hz = lambda m: 440 * 2 ** ((m - 69) / 12); chords = [(50, 57, 62, 66, 69), (47, 54, 59, 62, 69), (43, 55, 59, 62, 66), (45, 57, 61, 64, 71)]
    def put(b, at, y, g, pan):
        i = int(at * SR); y = y[: max(0, n - i)]; b[0][i:i + len(y)] += y * g * np.cos(pan * np.pi / 2); b[1][i:i + len(y)] += y * g * np.sin(pan * np.pi / 2)
    k = 0
    while k * bar < total:
        c = chords[k % 4]; d = bar + 1.6; t = np.arange(int(d * SR)) / SR; env = np.minimum(1, t / 1.3) * np.minimum(1, (d - t) / 1.6)
        for j, m in enumerate(c):
            for det, pan in ((-.0014, .25), (.0014, .75)): put((L, R), k * bar, env * (np.sin(2 * np.pi * hz(m) * (1 + det) * t) + .22 * np.sin(4 * np.pi * hz(m) * t)), .022 if j else .04, pan)
        if k >= 1:
            for q in range(8):
                if rng.random() < (.62 if q % 2 == 0 else .34): put((L, R), k * bar + q * bar / 8 + rng.normal(0, .006), tone(hz(c[1 + rng.integers(0, 4)] + 12), 1.8, .006, 3.2), .05 * rng.uniform(.6, 1), rng.uniform(.25, .75))
        if k >= 2:
            for q in range(4): put((L, R), k * bar + q * bar / 4, tone(hz(c[0] - 12 if c[0] > 48 else c[0]), .45, .012, 7, (1, .15)), .06, .5)
        k += 1
    y = np.stack([L, R], 1); f = np.ones(len(y)); a = int(1.2 * SR); f[:a] = np.linspace(0, 1, a); e = int(total * SR); z = int(2.2 * SR); f[e - z:e] = np.linspace(1, 0, z) ** 1.5; f[e:] = 0
    return y * f[:, None]


def click(kind):
    r = np.random.default_rng(1); d = .05 if kind == "click" else .022; t = np.arange(int(d * SR)) / SR
    return (r.normal(0, 1, len(t)) * np.exp(-t * 260) * .5 + np.sin(2 * np.pi * (1500 if kind == "click" else 2300) * t) * np.exp(-t * 150)) * (.05 if kind == "click" else .012)


def main():
    a = argparse.ArgumentParser(); a.add_argument("script"); a.add_argument("out"); a.add_argument("--model"); a.add_argument("--voices"); a.add_argument("--mix", action="store_true"); a = a.parse_args(); out = Path(a.out); s = json.loads(Path(a.script).read_text())
    if not a.mix:
        k = Kokoro(a.model, a.voices); v = sum(k.get_voice_style(n) * w for n, w in s["voice"].items()); t = 0; scenes, dry, cap = [], [], []
        def said(x):  # "say" in the script spells a name the way it sounds; captions keep the real spelling
            for w, h in s.get("say", {}).items(): x = x.replace(w, h)
            return x
        for sc in s["scenes"]:
            at = sc["lead"]; lines = []
            for text, sp, *gap in sc["lines"]:
                y = level(trim(k.create(said(text), voice=v, speed=sp * s["speed"], lang="en-us")[0])); d = len(y) / SR; dry.append((t + at, y)); lines.append([round(at, 3), round(at + d, 3)]); cap.append((t + at, t + at + d, text)); at += d + (gap[0] if gap else 0)
            scenes.append(dict(id=sc["id"], start=round(t, 3), length=round(at + sc["tail"], 3), lines=lines)); t += at + sc["tail"]
        x = np.zeros(int(t * SR) + SR)
        for at, y in dry: i = int(at * SR); x[i:i + len(y)] += y
        sf.write(out / "dry.wav", x, SR); (out / "voice.json").write_text(json.dumps(dict(length=round(t, 3), scenes=scenes), indent=1))
        ts = lambda q: f"{int(q // 60):02d}:{q % 60:06.3f}"; (out / "captions.vtt").write_text("WEBVTT\n\n" + "\n\n".join(f"{ts(b)} --> {ts(e)}\n{x}" for b, e, x in cap) + "\n"); print(round(t, 1), "seconds"); return
    # second pass, once the picture has said where its clicks are
    tm = json.loads((out / "voice.json").read_text()); fx = json.loads((out / "sounds.json").read_text()) if (out / "sounds.json").exists() else []; m = music(tm["length"]); sf.write(out / "music.wav", m, SR); f = np.zeros(len(m))
    for at, kind in fx: y = click(kind); i = int(at * SR); f[i:i + len(y)] += y[: len(f) - i]
    sf.write(out / "fx.wav", f, SR)
    graph = ("[0]aresample=48000,highpass=f=75,equalizer=f=230:t=q:w=1.1:g=-2.5,equalizer=f=3400:t=q:w=1.2:g=2.2,equalizer=f=11000:t=q:w=0.8:g=1.8,deesser=i=0.35,acompressor=threshold=-21dB:ratio=2.6:attack=9:release=140:makeup=2.2,aformat=channel_layouts=stereo,asplit=3[v][k][w];"
             "[w]aecho=0.7:0.5:23|37|53:0.16|0.11|0.07,highpass=f=300,lowpass=f=6500,volume=0.16[r];[1]aresample=48000,lowpass=f=5200,volume=1.25[m];[m][k]sidechaincompress=threshold=0.02:ratio=5:attack=60:release=520[d];[2]aresample=48000,aformat=channel_layouts=stereo[x];[v][r][d][x]amix=inputs=4:normalize=0,loudnorm=I=-16:TP=-1.5:LRA=9,aresample=48000,alimiter=limit=0.8:attack=2:release=60:level=false[o]")
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", out / "dry.wav", "-i", out / "music.wav", "-i", out / "fx.wav", "-filter_complex", graph, "-map", "[o]", "-t", str(tm["length"]), out / "voice.wav"], check=True)


main()
