# Plan: true pen strokes, sketches, theme button

Goal: the algebra section of the web artifact looks and runs like the reference
video. Every letter, mark and drawing is drawn stroke by stroke with the marker
on the line. Light/dark is one button away.

Labels say which model does the step (see MODEL_PLAN): haiku, sonnet or opus.

## Decisions

- **One ink pipeline.** A DOM-free module `web/ink.js`, inlined by `build.py`.
  Everything on the board is an ordered list of pen strokes, and
  `inkAt(ink, p)` gives what is drawn and where the pen is at progress `p`.
- **Single-line font.** One of the EMS single-line fonts from npm
  `hersheytext@2.0.0` (SIL OFL), fetched once and committed as `web/font.json`,
  so builds and the page stay offline. `−`, `→`, `₁`, `₂` are built from strokes.
- **Text layout from font widths**, not DOM measurement: fractions, raised and
  lowered digits, wrapped notes, and per-character boxes so a mark can target
  part of a line.
- **Sketches are data.** A beat-level `draw` key holding simple shapes (line,
  arrow, rect, ellipse, arc, poly, curve, label) in a 0-100 space. `into` adds
  strokes to an earlier sketch. It must be beat-level: the iOS decoder rejects
  an unknown `write`, but ignores an unknown beat key.
- **Theme.** Saved choice, then the host's `data-theme`, then the device.

## Steps

1. **[haiku] Baseline.** Run `build.py`, the browser check and the Swift tests
   (expect 38 passing).
2. **[sonnet] Font tool.** `web/tools/make_font.py` writes `web/font.json` and
   `web/FONT-LICENSE.txt`, plus a specimen page of the candidate fonts. Pick the
   font by eye against the video.
3. **[opus] Ink module.** `web/ink.js`: glyphs, `layoutText`, part boxes, mark
   shapes, step badges, `inkAt`, and a pure `layoutSegment`. `build.py` inlines
   it. Tests in `web/tests/ink.test.mjs` (`node --test`, SETT layout): every
   character has a glyph, wrapping holds, the pen sits on the stroke, all 12
   segments fit both board shapes.
4. **[opus] Switch board text to ink** in `web/template.html`: lessons, title
   (written and underlined), and the menus. The pen eases between positions and
   lifts while travelling.
5. **[sonnet] Marks, badges and graph as ink.** Circles, strikes, ticks, the
   green step numbers and the slope graph are drawn by the pen; the marker
   colour follows the stroke.
6. **[sonnet] Theme button, wipe, bottom bar.** Sun/moon button (key `T`),
   remembered; the board wipes and redraws. Caption bar laid out like the video.
7. **[opus] Sketch renderer.** `draw` beats render in the right column
   (inline on a tall board). One trial sketch first; Swift tests must still pass.
8. **[opus] Author the sketches.**
   - Linear equations: balance scale that loses 3 from each pan; level scale for
     the rule; x-boxes for x on both sides; area strip for the parentheses.
   - Slope: pen-drawn graphs; a downhill arrow for the negative slope; a
     rise/run staircase for the rule.
   - Factoring: area box for the basic problem; X-diamond (product over sum) for
     the rule and the negatives problem; area box for 2x² + 7x + 3.
9. **[sonnet] Browser test** `web/tests/e2e.mjs`: no errors, works with web
   fonts blocked, pen is on the active stroke, every segment finishes fully
   drawn inside the board, screenshots in 3 sizes x 2 themes.
10. **[haiku] Run everything.**
11. **[opus] Visual review** against the video frames, tune sizes and line
    weight, then update the artifact.
12. **[fable] One final review** of the diff summary and risky files.

## Risks

- A thin single-line font may be hard to read on a phone: keep a minimum line
  width and check the portrait screenshots.
- Several hundred paths per problem: only update strokes that changed.
- Sketches can crowd long problems: the fit test guards this.
- OFL needs the licence and attribution shipped with the page.
