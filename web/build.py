#!/usr/bin/env python3
"""Builds web/index.html: the browser version of Chalkwise.

It reads the same lesson files the iOS app uses (Chalkwise/Content/Lessons)
and embeds them in web/template.html, so both versions always teach the
same lessons. The template can also ask for web/ink.js (draws text as pen
strokes), web/font.json (its alphabet), web/fonts/ (the printed letters), web/speech.js (how things are read out),
web/timing.js (when the pen writes what), web/sheet.js (the notes to print) and
web/voice.json (the recordings).

An online page may only have a few hundred files, and there is one recording per
spoken line. So this also joins the recordings of each part of a lesson into one
file, web/packs/<voice>/<part>-<fingerprint>.mp3, and tells the page where each
line starts and ends in it. Put index.html and packs/ online; audio/ can stay home.

Run it after changing any of these:

    python3 web/build.py
"""
import base64
import hashlib
import json
import pathlib
import re
import sys

root = pathlib.Path(__file__).resolve().parent.parent
lessons_dir = root / "Chalkwise" / "Content" / "Lessons"

curriculum = json.loads((lessons_dir / "curriculum.json").read_text())
lessons = {}
for path in sorted(lessons_dir.glob("lesson-*.json")):
    lesson = json.loads(path.read_text())
    lessons[lesson["id"]] = lesson

web = root / "web"


def pack(voices):
    """Join the recordings of each part. Gives {voice: {part: {"url": ..., "at": {file: [start, end]}}}}."""
    packs = {}
    for who in voices["voices"]:
        folder = web / "packs" / who
        folder.mkdir(parents=True, exist_ok=True)
        packs[who], wanted = {}, set()
        for part, files in voices["parts"].items():
            joined, at = b"", {}
            for file in files:
                sound = (web / "audio" / who / f"{file}.mp3").read_bytes()
                at[file] = [len(joined), len(joined) + len(sound)]
                joined += sound
            # The fingerprint changes with the sound, so a browser never mixes an old file with a new page.
            name = f"{part}-{hashlib.sha256(joined).hexdigest()[:8]}.mp3"
            if not (folder / name).exists():
                (folder / name).write_bytes(joined)
            wanted.add(name)
            packs[who][part] = {"url": f"packs/{who}/{name}", "at": at}
        for old in folder.glob("*.mp3"):
            if old.name not in wanted:
                old.unlink()
    return packs


def font(name):
    """A font file as text, so it can be part of the page."""
    return base64.b64encode((web / "fonts" / f"{name}.woff2").read_bytes()).decode()


voices = {"voices": {}, "lines": {}, "parts": {}}
if (web / "voice.json").exists():
    voices = json.loads((web / "voice.json").read_text())
recorded = {"lines": voices["lines"], "packs": pack(voices)}

parts = {
    "__DATA__": json.dumps({"curriculum": curriculum, "lessons": lessons}, ensure_ascii=False),
    "__INK__": (web / "ink.js").read_text(),
    "__SHEET__": (web / "sheet.js").read_text(),
    "__SPEECH__": (web / "speech.js").read_text(),
    "__TIMING__": (web / "timing.js").read_text(),
    "__VOICE__": json.dumps(recorded, ensure_ascii=False, separators=(",", ":")),
    "__FONT__": (web / "font.json").read_text(),
    # The fonts' licences ask for their notices to travel with every copy, so they go inside the page.
    "__NOTICE__": "\n\n".join((web / f).read_text().strip() for f in ("FONT-LICENSE.txt", "fonts/LICENSE.txt")).replace("--", "- -"),
    "__NUNITO__": font("nunito"),
    "__LOGO__": font("patrick-hand-logo"),
}

# Fill in the placeholders in one pass, so inlined text is never searched itself.
# "</" becomes "<\/" (the same thing in JS and JSON) to never close the <script> tag early.
PLACEHOLDER = re.compile("|".join(parts))
template = (web / "template.html").read_text()
page = PLACEHOLDER.sub(lambda m: parts[m.group()].replace("</", "<\\/"), template)

left = sorted(set(re.findall(r"__[A-Z][A-Z0-9_]*__", page)))
if left:
    sys.exit(f"Error: nothing to put in place of {', '.join(left)}. web/index.html was not changed.")

(web / "index.html").write_text(page)
print(f"Built web/index.html with {len(lessons)} lessons")
