#!/usr/bin/env python3
"""Builds web/index.html: the browser version of Chalkwise.

It reads the same lesson files the iOS app uses (Chalkwise/Content/Lessons)
and embeds them in web/template.html, so both versions always teach the
same lessons. The template can also ask for web/ink.js (draws text as pen
strokes), web/font.json (its alphabet), web/speech.js (how things are read out),
web/timing.js (when the pen writes what), web/sheet.js (the notes to print) and
web/voice.json (the recordings).
Run it after changing any of these:

    python3 web/build.py
"""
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
parts = {
    "__DATA__": json.dumps({"curriculum": curriculum, "lessons": lessons}, ensure_ascii=False),
    "__INK__": (web / "ink.js").read_text(),
    "__SHEET__": (web / "sheet.js").read_text(),
    "__SPEECH__": (web / "speech.js").read_text(),
    "__TIMING__": (web / "timing.js").read_text(),
    "__VOICE__": (web / "voice.json").read_text() if (web / "voice.json").exists() else '{"lines": {}}',
    "__FONT__": (web / "font.json").read_text(),
    # The font's licence asks for its notice to travel with every copy, so it goes inside the page.
    "__NOTICE__": (web / "FONT-LICENSE.txt").read_text().strip().replace("--", "- -"),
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
