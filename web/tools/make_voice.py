#!/usr/bin/env python3
"""Record every line the tutor says, once in a man's voice and once in a woman's.

Install (in a virtual environment), plus ffmpeg and Node.js:
    pip install kokoro-onnx==0.7.0 soundfile

Download the two model files into one folder of your choice (not into the repo):
    https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/kokoro-v1.0.onnx
    https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/voices-v1.0.bin

Run, from anywhere:
    python web/tools/make_voice.py /path/to/model-folder           # record only new lines
    python web/tools/make_voice.py /path/to/model-folder --force   # record everything again

Writes web/audio/man/<key>.mp3, web/audio/woman/<key>.mp3 and web/voice.json
(the length of every recording, where the voice pauses in it, and which
recordings each part of a lesson needs). Run web/build.py afterwards.
The key comes from the exact text of the line, so a changed line gets a new file.
If you change a voice, a speed, say_as() or the sound settings, use --force:
files that already exist are otherwise left as they are.
"""
import argparse
import hashlib
import json
import multiprocessing as mp
import os
import re
import subprocess
from pathlib import Path

import numpy as np

WEB = Path(__file__).resolve().parent.parent
LESSONS = WEB.parent / "Chalkwise" / "Content" / "Lessons"
VOICES = {"man": ("am_michael", 0.85), "woman": ("af_heart", 0.84)}  # name, speed
RATE = 24000            # samples per second
LOUDNESS = -18.0        # LUFS
PEAK = 10 ** (-2 / 20)  # nothing louder than -2 dBFS
LEAD, TAIL = 0.05, 0.20  # seconds of silence before and after the speech


def lesson_lines():
    """Ask web/speech.js for the lines, so the page and the recorder always agree.

    Gives every line once, and the lines of each part: {"slope-0": [...], "slope-1": [...]}.
    """
    script = """
        const fs = require('fs'), path = require('path');
        const Speech = require(process.argv[1]), dir = process.argv[2];
        const names = fs.readdirSync(dir).filter(f => /^lesson-.*\\.json$/.test(f)).sort();
        const lessons = names.map(f => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
        const parts = {};
        for (const l of lessons) l.segments.forEach((s, i) => parts[l.id + '-' + i] = Speech.lines([{segments: [s]}]));
        console.log(JSON.stringify([Speech.lines(lessons), parts]));
    """
    out = subprocess.check_output(["node", "-e", script, str(WEB / "speech.js"), str(LESSONS)])
    return json.loads(out)


# The model reads a lone "a" as the article ("uh"). Where it is the letter a, we
# feed it "eigh", which it says as the letter's name. Each pattern matches only
# the letter, so the ordinary word "a" is left alone.
SAY_AS = [
    (r"\ba(?= is (\d|negative\b))", "eigh"),  # "a is 2"
    (r"\ba(?= times [b-z]\b)", "eigh"),       # "a times c"
    (r"\bA(?= C method\b)", "eigh"),          # "the A C method"
    (r"\ba(?=, b\b)", "eigh"),               # "a, b and c"
    (r"(?<=\d )a(?= is\b|, so\b)", "eigh"),  # "over 2 a is"
    (r"(?<=\btimes )a(?=[.,])", "eigh"),     # "2 times a."
    (r"\ba(?= is (already|one of the numbers of)\b)", "eigh"),  # "a is already 2"
    (r"\bA(?= [A-Z]\b)", "eigh"),             # "A B is 5": the side from A to B
    (r"(?<=[a-z,] )A\b", "eigh"),             # "angle A"
    (r"(?<=\b[A-Z] )A\b", "eigh"),           # "A S A"
    (r"(?<=\bangle )a\b", "eigh"),           # "the angle a"
    (r"\ba(?= squared\b| plus [ab]\b| and b\b)", "eigh"),  # "a squared plus b squared"
    (r"(?<=\bplus )a\b(?=[ ,.]*(plus|b\b|$))", "eigh"),
]


def say_as(line):
    """Turn a line into the text the model is given."""
    text = line
    for pattern, spoken in SAY_AS:
        text = re.sub(pattern, spoken, text)
    # The model silently drops minus signs and can't be trusted with other symbols.
    # A hyphen inside a word ("double-check") is fine.
    bad = re.search(r"[−+=<>≤≥×÷·²³/^$√∛±°π∠△≈≅∥⊥()⁰¹⁴-⁹⁻⁺ᐟⁿᵐˣʸᵗ₀-₉ₐ]|(?<![A-Za-z])-|-(?![A-Za-z])", text)
    if bad:
        raise SystemExit(f"Write {bad.group()!r} in words (see Speech.spoken): {line}")
    return text


def key_for(line):
    return hashlib.sha1(line.encode("utf-8")).hexdigest()[:10]


def mp3_path(voice, line):
    return WEB / "audio" / voice / f"{key_for(line)}.mp3"


# ---------- sound ----------

def ffmpeg(args, audio=None):
    data = None if audio is None else audio.astype(np.float32).tobytes()
    return subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-y", *args],
                          input=data, capture_output=True, check=True)


RAW = ["-f", "f32le", "-ar", str(RATE), "-ac", "1"]  # plain samples through a pipe


def trim(audio):
    """Cut the silence at both ends, leaving exactly LEAD and TAIL seconds."""
    frame = RATE // 100  # 10 ms
    loud = [np.abs(audio[i:i + frame]).max() for i in range(0, len(audio), frame)]
    # 50 dB under the peak is low enough to keep soft endings such as "f" and "th".
    heard = np.nonzero(np.array(loud) > max(loud) * 10 ** (-50 / 20))[0]
    speech = audio[heard[0] * frame:(heard[-1] + 1) * frame].copy()
    fade = np.linspace(0, 1, RATE // 200)  # 5 ms, so the cuts don't click
    speech[:len(fade)] *= fade
    speech[-len(fade):] *= fade[::-1]
    return np.concatenate([np.zeros(int(LEAD * RATE)), speech, np.zeros(int(TAIL * RATE))])


def loudness(audio):
    """Integrated loudness in LUFS, as measured by ffmpeg."""
    log = ffmpeg([*RAW, "-i", "-", "-af", "ebur128", "-f", "null", "-"], audio).stderr.decode()
    return float(re.findall(r"I:\s+(-?[\d.]+) LUFS", log)[-1])


def limit(audio):
    """Turn down the few loud peaks smoothly, so none goes over PEAK."""
    window = RATE // 200  # 5 ms each side
    gain = np.minimum(1.0, PEAK / np.maximum(np.abs(audio), 1e-9))
    padded = np.pad(gain, 2 * window, mode="edge")
    lowest = np.lib.stride_tricks.sliding_window_view(padded, 2 * window + 1).min(axis=1)
    smooth = np.convolve(lowest, np.ones(2 * window + 1) / (2 * window + 1), mode="valid")
    return audio * smooth


def master(audio):
    """Trim, bring to the target loudness with a fixed gain, and limit peaks.

    ffmpeg's one-pass loudnorm is unreliable on short lines, so we measure and
    multiply instead. Limiting takes a little loudness away, so do it twice.
    """
    audio = trim(audio)
    gain = 1.0
    for _ in range(2):
        gain *= 10 ** ((LOUDNESS - loudness(limit(audio * gain))) / 20)
    return limit(audio * gain)


def save_mp3(audio, path):
    part = path.with_suffix(".part")  # so a stopped run never leaves half a file
    ffmpeg([*RAW, "-i", "-", "-c:a", "libmp3lame", "-b:a", "48k", "-f", "mp3", str(part)], audio)
    part.replace(path)


def seconds(path):
    """Length of an mp3, counted by decoding it."""
    samples = ffmpeg(["-i", str(path), *RAW, "-"]).stdout
    return round(len(samples) / 4 / RATE, 2)


# ---------- where the voice pauses, so the pen can keep up with it ----------

SILENT = 10 ** (-42 / 20)


def silences(audio):
    """Silences of 0.17 seconds or more inside the line: [(from, to), ...] in seconds."""
    step = RATE // 100
    quiet = np.sqrt(np.convolve(audio**2, np.ones(2 * step) / (2 * step), "same")[::step]) < SILENT
    edges = np.flatnonzero(np.diff(np.concatenate([[0], quiet.astype(int), [0]])))
    found = [(a / 100, b / 100) for a, b in zip(edges[::2], edges[1::2]) if b - a >= 17]
    return [(a, b) for a, b in found if a > 0.25 and b < len(audio) / RATE - 0.05]


def pauses(line, path):
    """Match the silences with the punctuation of the line: [[character, from, to], ...].

    Some marks have no pause and some pauses have no mark. Of all the ways to pair
    them up, in order, take the one where the voice speaks at the most even pace.
    """
    samples = np.frombuffer(ffmpeg(["-i", str(path), *RAW, "-"]).stdout, np.float32)
    gaps, length = silences(samples), len(samples) / RATE
    marks = [i for i, ch in enumerate(line) if ch in ",.;:?!" and i < len(line) - 1]
    # how much there is to say before each character: a digit is a whole word
    said = np.concatenate([[0], np.cumsum([4 if c.isdigit() else c.isalpha() or c == " " for c in line])])
    pace = (length - 0.3 - sum(b - a for a, b in gaps)) / said[-1]

    best = {(-1, -1): (0.0, None)}  # (mark, gap) paired last -> cost so far, the pair before it
    def cost(before, mark, gap):
        m, g = before
        start, second = (said[m + 1], gaps[g][1]) if m >= 0 else (0, 0.1)
        last = mark is None
        until, now = (said[-1], length - 0.2) if last else (said[mark], gaps[gap][0])
        skipped_gaps = gaps[g + 1 : len(gaps) if last else gap]
        skipped_marks = [line[i] for i in marks if i > m and (last or i < mark)]
        expected, took = (until - start) * pace, now - second - sum(b - a for a, b in skipped_gaps)
        total = (took - expected) ** 2 / (0.05 + 0.1 * expected)
        total += sum(4 * (b - a) for a, b in skipped_gaps) + sum(0.1 if c == "," else 1.0 for c in skipped_marks)
        if not last and line[mark] in ".?!" and gaps[gap][1] - gaps[gap][0] < 0.3:
            total += 0.4
        return total
    for gap in range(len(gaps)):
        for mark in marks:
            options = [(best[b][0] + cost(b, mark, gap), b) for b in list(best) if b[0] < mark and b[1] < gap]
            best[(mark, gap)] = min(options)
    at = min((c + cost(b, None, None), b) for b, (c, _) in best.items())[1]
    out = []
    while at != (-1, -1):
        out.append([at[0], *(round(t, 2) for t in gaps[at[1]])])
        at = best[at][1]
    return out[::-1]


# ---------- recording, in several processes ----------

model = None  # each worker process loads its own copy


def load_model(folder):
    global model
    import onnxruntime as rt
    from kokoro_onnx import Kokoro
    options = rt.SessionOptions()
    options.intra_op_num_threads = 1  # 4 processes x 1 thread was the fastest
    options.inter_op_num_threads = 1
    session = rt.InferenceSession(str(folder / "kokoro-v1.0.onnx"), options,
                                  providers=["CPUExecutionProvider"])
    model = Kokoro.from_session(session, str(folder / "voices-v1.0.bin"))


def record(job):
    voice, line = job
    name, speed = VOICES[voice]
    # trim=False: we do our own, gentler trimming
    audio, rate = model.create(say_as(line), voice=name, speed=speed, lang="en-us", trim=False)
    assert rate == RATE
    save_mp3(master(audio), mp3_path(voice, line))
    return f"{voice:5} {key_for(line)}  {line[:60]}"


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("models", type=Path, help="folder with the two model files")
    parser.add_argument("--force", action="store_true", help="record existing files again")
    args = parser.parse_args()
    for name in ("kokoro-v1.0.onnx", "voices-v1.0.bin"):
        if not (args.models / name).is_file():
            parser.error(f"{name} is not in {args.models} (see the top of this file)")

    lines, parts = lesson_lines()
    for line in lines:
        say_as(line)  # stop before recording anything if a line has symbols in it

    for voice in VOICES:
        (WEB / "audio" / voice).mkdir(parents=True, exist_ok=True)
    jobs = [(v, l) for l in lines for v in VOICES if args.force or not mp3_path(v, l).exists()]
    print(f"{len(lines)} lines, {len(jobs)} recordings to make")
    if jobs:
        with mp.Pool(4, initializer=load_model, initargs=(args.models,)) as pool:
            for done, message in enumerate(pool.imap_unordered(record, jobs), 1):
                print(f"[{done}/{len(jobs)}] {message}", flush=True)

    # Remove recordings of lines that no longer exist.
    wanted = {key_for(line) for line in lines}
    for voice in VOICES:
        for path in (WEB / "audio" / voice).iterdir():
            if re.fullmatch(r"[0-9a-f]{10}\.mp3", path.name) and path.stem not in wanted:
                path.unlink()
                print("removed", path.relative_to(WEB))

    # voice.json, one lesson line per text line so changes are easy to read.
    entries = []
    for line in lines:
        info = {"file": key_for(line), **{v: seconds(mp3_path(v, line)) for v in VOICES}}
        info["pauses"] = {v: pauses(line, mp3_path(v, line)) for v in VOICES}
        entries.append(f"    {json.dumps(line, ensure_ascii=False)}: {json.dumps(info)}")
    names = json.dumps({v: name for v, (name, _) in VOICES.items()})
    needs = [f"    {json.dumps(part)}: {json.dumps([key_for(line) for line in said])}" for part, said in parts.items()]
    text = (f'{{\n  "voices": {names},\n  "lines": {{\n' + ",\n".join(entries)
            + '\n  },\n  "parts": {\n' + ",\n".join(needs) + "\n  }\n}\n")
    (WEB / "voice.json").write_text(text, encoding="utf-8")
    print("wrote", WEB / "voice.json")


if __name__ == "__main__":
    main()
