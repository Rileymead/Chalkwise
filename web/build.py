#!/usr/bin/env python3
"""Builds web/index.html: the browser version of Chalkwise.

It reads the same lesson files the iOS app uses (Chalkwise/Content/Lessons)
and embeds them in web/template.html, so both versions always teach the
same lessons. Run it after changing a lesson:

    python3 web/build.py
"""
import json
import pathlib

root = pathlib.Path(__file__).resolve().parent.parent
lessons_dir = root / "Chalkwise" / "Content" / "Lessons"

curriculum = json.loads((lessons_dir / "curriculum.json").read_text())
lessons = {}
for path in sorted(lessons_dir.glob("lesson-*.json")):
    lesson = json.loads(path.read_text())
    lessons[lesson["id"]] = lesson

data = json.dumps({"curriculum": curriculum, "lessons": lessons}, ensure_ascii=False)
data = data.replace("</", "<\\/")  # never close the <script> tag early

template = (root / "web" / "template.html").read_text()
(root / "web" / "index.html").write_text(template.replace("__DATA__", data))
print(f"Built web/index.html with {len(lessons)} lessons")
