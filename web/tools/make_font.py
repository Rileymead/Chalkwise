#!/usr/bin/env python3
"""Builds web/font.json: the single-line handwriting alphabet the board is drawn with.

A normal font describes the *outline* of each letter. A single-line font describes
the path a pen takes, which is what lets Chalkwise draw each letter stroke by stroke.

The source is the EMS single-line SVG fonts (SIL Open Font License) shipped in the
npm package hersheytext@2.0.0. This script downloads that package once, keeps only
the characters we need, turns curves into short straight segments, flips the y axis
(fonts are y-up, screens are y-down) and writes a small JSON file that is committed,
so normal builds never touch the network.

    python3 web/tools/make_font.py                 # rebuild web/font.json
    python3 web/tools/make_font.py --specimen out.html   # compare candidate fonts
"""
import io, json, pathlib, re, sys, tarfile, urllib.request
import xml.etree.ElementTree as ET

PACKAGE = "https://registry.npmjs.org/hersheytext/-/hersheytext-2.0.0.tgz"
CHOSEN = "EMSTech"   # closest to marker handwriting; see --specimen to compare
KEEP = [chr(c) for c in range(32, 127)] + list("×·÷²")
CURVE_STEPS = 6

root = pathlib.Path(__file__).resolve().parent.parent


def fetch_fonts():
    """Returns {font name: svg text} for every font in the package."""
    data = urllib.request.urlopen(PACKAGE, timeout=60).read()
    fonts = {}
    with tarfile.open(fileobj=io.BytesIO(data), mode="r:gz") as tar:
        for member in tar.getmembers():
            m = re.fullmatch(r"package/svg_fonts/(\w+)\.svg", member.name)
            if m:
                fonts[m.group(1)] = tar.extractfile(member).read().decode("utf-8")
    return fonts


def strokes_from_path(d, flip):
    """Turns an SVG path (absolute M, L and C only) into a list of polylines."""
    tokens = re.findall(r"[MLC]|-?\d*\.?\d+(?:e-?\d+)?", d)
    strokes, cur, i, cmd = [], None, 0, None
    def num():
        nonlocal i
        v = float(tokens[i]); i += 1
        return v
    while i < len(tokens):
        if tokens[i] in "MLC":
            cmd = tokens[i]; i += 1
            continue
        if cmd == "M":
            cur = [(num(), num())]; strokes.append(cur); cmd = "L"
        elif cmd == "L":
            cur.append((num(), num()))
        elif cmd == "C":
            p0 = cur[-1]; p1 = (num(), num()); p2 = (num(), num()); p3 = (num(), num())
            for k in range(1, CURVE_STEPS + 1):
                t = k / CURVE_STEPS; u = 1 - t
                cur.append(tuple(u**3 * a + 3 * u * u * t * b + 3 * u * t * t * c + t**3 * e
                                 for a, b, c, e in zip(p0, p1, p2, p3)))
        else:
            raise ValueError("unsupported path command in " + d[:40])
    out = []
    for s in strokes:
        if len(s) < 2:
            s = [s[0], (s[0][0] + 1, s[0][1])]      # a dot: give it a tiny length
        out.append([round(v) for x, y in s for v in (x, flip - y)])
    return out


def convert(svg):
    tree = ET.fromstring(re.sub(r"<!DOCTYPE[^>]*>", "", svg))
    ns = {"s": "http://www.w3.org/2000/svg"}
    font = tree.find(".//s:font", ns); face = font.find("s:font-face", ns)
    ascent = float(face.get("ascent")); default_adv = float(font.get("horiz-adv-x"))
    glyphs = {}
    for g in font.findall("s:glyph", ns):
        ch = g.get("unicode")
        if ch in KEEP:
            glyphs[ch] = {"a": round(float(g.get("horiz-adv-x", default_adv))),
                          "s": strokes_from_path(g.get("d", ""), ascent)}
    missing = [c for c in KEEP if c not in glyphs]
    return {"name": face.get("font-family"), "em": int(face.get("units-per-em")),
            "ascent": round(ascent), "cap": round(float(face.get("cap-height"))),
            "x": round(float(face.get("x-height"))), "glyphs": glyphs}, missing


def notice(svg):
    return re.search(r"<metadata>(.*?)</metadata>", svg, re.S).group(1).strip()


def specimen(fonts, path):
    lines = ["Solve 2x + 3 = 11", "x² + 5x + 6 = (x + 2)(x + 3)", "What do you think comes next?"]
    html = ["<body style='background:#fbfbf9;font:14px sans-serif'>"]
    for name in ["EMSReadability", "EMSElfin", "EMSTech", "EMSNixish", "EMSFelix", "EMSAllure", "HersheySans1", "HersheyScript1"]:
        if name not in fonts: continue
        font, _ = convert(fonts[name])
        html.append(f"<h3>{name}</h3><svg viewBox='0 0 3600 760' width='1100' fill='none' stroke='#24272c' stroke-width='14' stroke-linecap='round' stroke-linejoin='round'>")
        for row, text in enumerate(lines):
            x = 20
            for ch in text:
                g = font["glyphs"].get(ch)
                if g is None: x += 300; continue
                for s in g["s"]:
                    pts = " ".join(f"{x + s[k] * .22:.0f},{row * 250 + s[k + 1] * .22 + 10:.0f}" for k in range(0, len(s), 2))
                    html.append(f"<polyline points='{pts}'/>")
                x += g["a"] * .22
        html.append("</svg>")
    pathlib.Path(path).write_text("\n".join(html))


if __name__ == "__main__":
    fonts = fetch_fonts()
    if len(sys.argv) > 2 and sys.argv[1] == "--specimen":
        specimen(fonts, sys.argv[2]); print("Wrote", sys.argv[2]); sys.exit()
    font, missing = convert(fonts[CHOSEN])
    (root / "font.json").write_text(json.dumps(font, separators=(",", ":"), ensure_ascii=False))
    (root / "FONT-LICENSE.txt").write_text(
        "The handwriting alphabet in font.json (and embedded in index.html) is derived from:\n\n"
        + notice(fonts[CHOSEN]) + "\n\nIt is used under the SIL Open Font License, version 1.1:\n"
        "https://openfontlicense.org/open-font-license-official-text/\n"
        "The glyph paths were subset and converted to polylines by web/tools/make_font.py.\n")
    print(f"Wrote web/font.json: {font['name']}, {len(font['glyphs'])} glyphs, missing {missing or 'none'}")
