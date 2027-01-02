/* Ink: turns lesson text into pen strokes.
 *
 * Everything on the board is a list of strokes, in the order a hand would draw
 * them. This file only does geometry: it never touches the page, so the same
 * code runs in the browser (it defines a global called Ink) and in the tests
 * (node: const Ink = require('./ink.js')).
 *
 * THE BASIC SHAPES
 *   stroke  {pts: [x0,y0, x1,y1, ...], color, width}
 *             One pen-down line. color is a name ('ink', 'blue', 'red', 'green', 'muted'),
 *             never a CSS colour, so the theme can choose the real one.
 *   box     {x, y, w, h}        x,y is the top left corner. y grows downwards.
 *   layout  {strokes, w, h, plain, boxes, lines, x, y, size}   from layoutText
 *   ink     {strokes, lengths, starts, ends, total}            from make
 *
 * TEXT
 *   Ink.setFont(fontJson)            Call once first, with web/font.json.
 *   Ink.layoutText(markup, {size, maxWidth, color, width, seed, hang}) -> layout
 *       size      em size in board units, like CSS font-size. Capitals and digits
 *                 are about 0.66 x size tall, a line of text is 1.23 x size.
 *       maxWidth  wrap at spaces to stay within this width, if possible at a wide
 *                 gap (3+ spaces) or at least not inside brackets. A single word (or
 *                 fraction) that is wider than maxWidth is not broken.
 *       color     default 'ink'.
 *       width     line thickness. Default Ink.penWidth(size).
 *       seed      any string. Same text + same seed = exactly the same wobble,
 *                 whatever the size or wrapping. Default: the text itself.
 *       hang      indent for the 2nd line onwards, in board units. Default 0.
 *     Result:
 *       plain     the text without markup. A fraction {top}/{bottom} becomes
 *                 "top/bottom": "−{2}/{3}x" gives "−2/3x". A root √{x + 1} becomes "√x + 1".
 *       boxes     boxes[i] is the box around the ink of plain[i]. The "/" of a
 *                 fraction is its bar. A space gets a box as wide as the gap.
 *       lines     [{y, h, baseline, axis}] one per line. axis is the height of
 *                 the minus sign and the fraction bar.
 *       x, y      where the layout is on the board (0,0 until it is moved).
 *   Ink.partBoxes(layout, part, all) -> [box]
 *       Boxes around the first match of part (or every match, if all is true).
 *       part may contain fraction markup. No part, or no match: the whole layout.
 *   Ink.plainText(markup) -> string  Same rule as layout.plain.
 *   Ink.missing(text) -> [chars]     Characters we can't draw (they leave a gap).
 *   Ink.penWidth(size) -> number     Line thickness for text of that size.
 *
 * MARKS   All return [stroke]. seed is any string. opts: {color, width}.
 *   Ink.circle(box, seed, opts)      Loop around the box, ends overlap. red
 *   Ink.strike(box, seed, opts)      Line through the box. red
 *   Ink.tick(box, seed, opts)        Check mark just right of the box. green
 *   Ink.underline(box, seed, opts)   Line just below the box. blue
 *   Ink.badge(n, cx, cy, r, opts)    Step number in a circle. green
 *
 * DRAWING OVER TIME
 *   Ink.make(strokes) -> ink         Measures the strokes. Moving between strokes
 *                                    with the pen lifted also takes some time.
 *   Ink.at(ink, p) -> {done, partial, pen: [x,y], down}      p goes 0..1
 *       Strokes 0..done-1 are complete. Stroke number `done` is drawn up to the
 *       fraction `partial` of its length. down is false while the pen is lifted.
 *       pen is null only if there are no strokes.
 *   Ink.pointAt(stroke, f) -> [x,y]  The point a fraction f along a stroke.
 *
 * HELPERS
 *   Ink.path(stroke) -> string       'M.. L..' for the d attribute of an SVG path.
 *   Ink.translate(strokes, dx, dy) and Ink.scale(strokes, k, cx, cy) -> new strokes
 *   Ink.move(layout, dx, dy) -> layout   Moves strokes, boxes and lines together.
 *   Ink.bounds(strokes) -> box or null   Ignores line thickness.
 *
 * THE SLOPE GRAPH
 *   Ink.graphInk(graph, box, seed) -> [stroke]
 *       graph is the lesson's {xRange, yRange, points, drawLine, showRiseRun}.
 *       Axes and their numbers use the colour name 'muted'.
 *
 * SKETCHES   Small drawings, written as data in the lesson: the "draw" key of a beat.
 *   {alt, size: [w, h], id, shapes: [...]}      a new sketch
 *   {alt, into: id, shapes: [...]}              more strokes in an earlier sketch (same segment)
 *       size    the sketch's own coordinate space: 0,0 is its top left corner, y grows
 *               downwards. Every shape stays inside it. One unit is about one board unit.
 *       alt     one sentence saying what is drawn, for people who can't see it.
 *       shapes  drawn in this order. Each has exactly one of these keys:
 *         line    [x1,y1, x2,y2]
 *         arrow   [x1,y1, x2,y2, ...]   Head at the last point; more than two points bend it.
 *                                       both: true puts a head on each end.
 *         rect    [x, y, w, h]
 *         circle  [cx, cy, r]
 *         ellipse [cx, cy, rx, ry]
 *         arc     [cx, cy, r, from, to]   Degrees, as on a protractor: 0 is right, 90 is up.
 *         poly    [x1,y1, x2,y2, ...]   Straight sides. closed: true joins the ends.
 *         curve   [x1,y1, x2,y2, ...]   A smooth line through the points.
 *         label   "text"                Needs at: [x, y], the middle of the text. size is
 *                                       optional (40). Fractions work as in all other text.
 *       and may add: color (a colour name, default 'ink'), dashed: true, and hatch: true
 *       (rect, circle, ellipse and closed poly: fills it with slanted lines).
 *   Ink.sketchInk(draw, box, seed) -> [stroke]
 *       Draws the shapes scaled to box, with a hand's wobble. For an `into` drawing,
 *       pass the size and the box of the sketch it is added to.
 *   Ink.SHAPES   the names of the shapes above.
 *
 * A WHOLE BOARD
 *   Ink.layoutSegment(segment, {w, h, portrait, look, take}) ->
 *     {fs, fits, title, items, sketches, badges, marks, doodles}
 *       look    which set of sketches to use: 0 for "draw", 1 for "draw2", 2 for "draw3".
 *               Ink.looks(segment) says how many there are.
 *       take    any number. Another number is the same board, handwritten once more.
 *       fs      how much the text was scaled to fit. fits is false if even the
 *               smallest size was too big (the tests make sure this never happens).
 *               1 is the normal size, a short problem is written bigger.
 *       title   {ink, box, layout}                  includes the underline
 *       items   [{id, step, first, kind, write, box, ink, layout}]
 *                 kind is math, answer, note, text, rule or graph. first is true
 *                 for the first item of its step. A graph has ink (see graphInk)
 *                 but no layout. write is the lesson's own data.
 *       sketches [{id, step, first, draw, box, ink}]  one for every "draw", also the `into` ones,
 *                 which have the box of the sketch they are added to. In lesson order.
 *       badges  [{step, box, ink}]                  steps 1 and up
 *       marks   [{id, step, target, kind, color, ink}]    target is an item id
 *       doodles [{id, step, target, kind, box, ink}]  the ones there was room for
 *     Everything is in board units. The ids are the ones LessonPlayer.board()
 *     uses: segment-step-beat, plus "-d" for a sketch, "-m" for a mark or "-k" for a doodle.
 *
 * DOODLES  A beat's "doodle" is one of these, or a list with one for each look:
 *         {"star": id}  {"smile": id}  {"bang": id}      a small star, face or !! next to the item
 *         {"rays": id}  {"wave": id}                     lines bursting from it, or a wavy line below it
 *         {"note": id, "text": "..."}                    a short note with an arrow to it
 *       id is the "id" of something written ("write") or sketched ("draw"). They may add
 *       part (point at only that part of the line) and color.
 */
var Ink = (() => {
  'use strict';

  /* ---------- Sizes, in font units (1000 units = 1 em = `size`) ----------
     Heights are measured down from the top of the line. */
  const BASELINE = 800;       // letters stand on this
  const BOTTOM = 1230;        // the tails of g and y reach here
  const AXIS = 520;           // the middle of + − = and the fraction bar
  const FRACTION_SCALE = 0.7; // digits in a fraction, compared with normal ones
  const FRACTION_GAP = 135;   // space between the bar and the digits
  const SPACE = 300;          // the font's own space is a bit wide for maths
  const TRACKING = 22;        // extra room after every character
  const THIN = 0.82;          // thinner line for small digits, so they stay clear
  const FALLBACK_ADVANCE = 500;
  const LIFT_COST = 0.3;      // moving with the pen up, compared with drawing
  const NARROW = 0.86;        // letters are this much narrower than the font draws them...
  const SLANT = 0.1;          // ...and lean to the right, like quick marker writing

  let font = null;
  const setFont = json => { font = json; };

  /* ---------- Repeatable randomness ----------
     The same seed always gives the same numbers, so writing doesn't change
     shape when the board is laid out again. Returns a function giving -1..1. */
  function wobbler(seed) {
    let h = 2166136261;
    for (const ch of String(seed)) h = Math.imul(h ^ ch.codePointAt(0), 16777619);
    return () => {
      h = (h + 0x6D2B79F5) | 0;
      let t = Math.imul(h ^ (h >>> 15), 1 | h);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296 * 2 - 1;
    };
  }

  /* ---------- Characters ----------
     A glyph is {a: how far to move on, s: [strokes]}, as in font.json. */

  // Symbols the font lacks, or draws badly for maths (its × is the letter x).
  const DRAWN = {
    '1': {a: 330, s: [[92, 268, 150, 216, 208, 134, 200, 460, 196, 784]]},   // the font's 1 is a bare line: 11 looked like ||
    '−': {a: 551, s: [[95, 526, 290, 516, 495, 521]]},
    '→': {a: 760, s: [[70, 526, 350, 516, 660, 520], [510, 395, 665, 520, 520, 650]]},
    '×': {a: 500, s: [[115, 385, 385, 655], [385, 385, 115, 655]]},
    '÷': {a: 551, s: [[95, 526, 290, 516, 495, 521], [288, 345, 302, 351], [288, 685, 302, 691]]},
    '±': {a: 551, s: [[290, 270, 296, 620], [105, 446, 290, 438, 485, 442], [105, 745, 290, 738, 485, 742]]},
    '√': {a: 460, s: [[60, 560, 130, 520, 225, 800, 400, 190]]},   // only without anything below it. See rootPiece
    '∛': {a: 460, s: [[60, 560, 130, 520, 225, 800, 400, 190]]},
    '·': {a: 190, s: [[86, 514, 102, 520]]},
    '.': {a: 205, s: [[108, 788, 124, 792]]},                     // the font leaves so little room that 1.5 looked like 15
    // Geometry. A point given twice is a sharp corner.
    '°': {a: 265, s: [[150, 172, 88, 205, 78, 268, 128, 312, 190, 290, 205, 225, 160, 176]]},
    'π': {a: 560, s: [[70, 425, 160, 392, 320, 400, 490, 378], [195, 400, 190, 600, 135, 795], [375, 394, 360, 620, 385, 765, 460, 780]]},
    '∠': {a: 560, s: [[400, 270, 95, 785, 95, 785, 480, 780]]},
    '△': {a: 600, s: [[295, 265, 85, 785, 85, 785, 510, 788, 510, 788, 300, 262]]},
    '≈': {a: 551, s: [[90, 470, 180, 405, 300, 460, 400, 500, 495, 430], [90, 640, 180, 575, 300, 630, 400, 670, 495, 600]]},
    '≅': {a: 551, s: [[90, 400, 180, 335, 300, 390, 400, 430, 495, 360], [95, 545, 290, 536, 495, 541], [95, 685, 290, 678, 495, 681]]},
    '∥': {a: 480, s: [[215, 290, 130, 800], [365, 290, 280, 800]]},
    '⊥': {a: 560, s: [[290, 300, 285, 785], [85, 790, 290, 782, 490, 787]]},
    '≤': {a: 520, s: [[455, 285, 290, 385, 140, 465, 300, 540, 465, 610], [135, 735, 300, 728, 470, 731]]},
    '≥': {a: 520, s: [[140, 285, 300, 370, 465, 455, 310, 535, 140, 610], [135, 735, 300, 728, 470, 731]]},
  };
  // Characters written the same way as another one.
  const SAME_AS = {'’': "'", '‘': "'", '“': '"', '”': '"', '–': '−', '—': '−', '\u00a0': ' '};
  // Exponents and the base of a log are small copies of these: 2⁻³, xᵐ⁺ⁿ, 27²ᐟ³, log₂ 8.
  const RAISED = '⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺ᐟⁿᵐˣʸᵗ', RAISED_AS = '0123456789−+/nmxyt', LOWERED = '₀₁₂₃₄₅₆₇₈₉ₐ', LOWERED_AS = '0123456789a';

  /* ---------- Handwriting ----------
     Nobody writes a letter the same way twice. Common characters have other ways to
     write them (OTHER), and every single letter is then bent, tilted and resized. */
  const MESS = 1;                             // 0 = a neat font, 1 = natural, 1.6 = loose
  // Points on a smooth path through the given points. Repeating a point makes a corner.
  function flow(p, steps = 5) {
    const n = p.length / 2, at = i => { i = Math.max(0, Math.min(n - 1, i)); return [p[2 * i], p[2 * i + 1]]; }, out = [p[0], p[1]];
    for (let i = 0; i < n - 1; i++) {
      const a = at(i - 1), b = at(i), c = at(i + 1), d = at(i + 2);
      if (b[0] === c[0] && b[1] === c[1]) continue;
      for (let k = 1; k <= steps; k++) {
        const t = k / steps, t2 = t * t, t3 = t2 * t;
        for (const v of [0, 1]) out.push(0.5 * (2 * b[v] + (c[v] - a[v]) * t + (2 * a[v] - 5 * b[v] + 4 * c[v] - d[v]) * t2 + (3 * b[v] - a[v] - 3 * c[v] + d[v]) * t3));
      }
    }
    return out;
  }
  const alt = (a, ...s) => ({a, s: s.map(p => flow(p))});
  const OTHER = {
    '0': [alt(560, [300,140, 160,220, 100,450, 150,700, 290,800, 430,700, 480,450, 410,220, 280,145, 215,195])],
    '2': [alt(560, [120,250, 210,145, 340,140, 425,230, 390,370, 270,540, 130,720, 95,785, 135,728, 220,722, 330,775, 450,790, 530,750]),
          alt(530, [115,230, 220,140, 370,145, 430,240, 360,400, 230,590, 95,785, 95,785, 300,772, 500,790])],
    '3': [alt(510, [110,190, 230,130, 370,150, 410,250, 340,370, 210,425, 210,425, 360,450, 440,570, 410,710, 270,800, 90,755])],
    '4': [alt(520, [170,150, 140,330, 95,530, 95,530, 300,525, 470,500], [370,300, 360,550, 345,820]),
          alt(520, [335,150, 210,340, 80,570, 80,570, 280,565, 490,550], [345,145, 340,480, 325,810])],
    '5': [alt(540, [180,150, 150,290, 130,410, 130,410, 260,375, 410,440, 450,600, 370,740, 220,800, 80,755], [175,150, 310,155, 470,130])],
    '6': [alt(530, [400,150, 240,280, 130,480, 115,670, 220,795, 370,770, 430,640, 350,530, 210,550, 125,650])],
    '7': [alt(520, [90,175, 270,165, 450,160, 450,160, 340,420, 220,800], [180,490, 290,478, 400,470])],
    '8': [alt(540, [405,235, 290,140, 160,190, 150,310, 270,430, 410,560, 410,710, 270,800, 130,730, 140,580, 270,440, 400,320, 425,215])],
    '9': [alt(530, [410,235, 290,150, 150,210, 110,370, 210,480, 350,430, 420,250, 425,190, 415,480, 365,805])],
    'x': [alt(490, [95,430, 165,365, 225,470, 275,650, 330,785, 415,740], [400,375, 290,520, 190,680, 85,800]),
          alt(490, [105,385, 200,400, 235,585, 190,760, 90,785], [405,385, 305,410, 245,590, 300,765, 410,775])],
    'y': [alt(500, [110,380, 120,570, 200,665, 320,600, 390,390], [395,375, 380,680, 330,950, 220,1090, 110,1040, 140,930])],
    'a': [alt(520, [400,430, 270,375, 140,490, 110,680, 200,795, 330,710, 395,440, 395,440, 390,670, 430,790, 500,765])],
    'e': [alt(470, [125,610, 270,600, 390,520, 340,395, 220,375, 120,510, 120,690, 220,800, 350,780, 430,695])],
    't': [alt(420, [230,215, 215,480, 225,710, 300,800, 390,755], [85,405, 230,395, 375,380])],
    'n': [alt(500, [120,385, 130,600, 115,800, 115,800, 125,600, 205,440, 315,380, 385,480, 378,670, 405,800])],
    'o': [alt(510, [290,378, 160,430, 100,610, 170,775, 310,795, 420,660, 400,465, 280,375, 215,400])],
    's': [alt(460, [380,430, 270,372, 160,430, 180,550, 310,620, 370,720, 270,805, 110,765])],
    'r': [alt(410, [125,385, 135,590, 120,800, 120,800, 130,610, 190,450, 290,380, 370,415])],
    'h': [alt(500, [130,130, 125,450, 110,800, 110,800, 122,610, 210,440, 320,400, 382,520, 388,800])],
    'u': [alt(510, [110,380, 105,630, 180,785, 310,730, 385,390, 385,390, 382,660, 430,800])],
    'l': [alt(260, [140,130, 125,450, 128,710, 200,800])],
    'i': [alt(240, [130,390, 122,600, 140,795], [135,240, 146,252])],
  };

  // The same glyph as a hand would write it this time. All numbers are font units.
  function byHand(ch, glyph, seed) {
    if (!glyph.s.length || !MESS) return glyph;
    const r = wobbler(seed + 'hand'), forms = OTHER[ch], pick = Math.abs(r());
    if (forms && pick > 0.34) glyph = forms[Math.floor((pick - 0.34) / 0.66 * forms.length * 0.9999)];
    const m = MESS, midX = glyph.a / 2, sx = 1 + r() * 0.085 * m, sy = 1 + r() * 0.06 * m, lean = r() * 0.075 * m, tilt = r() * 0.05 * m;
    const f1 = r() * 3, f2 = r() * 3, bow = 13 * m;
    return {...glyph, a: glyph.a * (1 + (sx - 1) * 0.7) + r() * 20 * m, s: glyph.s.map(s => {
      let p = s;
      if (s.length <= 12 && s.length > 4) p = flow(s, 4);
      if (s.length === 4 && Math.hypot(s[2] - s[0], s[3] - s[1]) > 60) p = bend([s[0], s[1]], [(s[0] + s[2]) / 2 + r() * 22 * m, (s[1] + s[3]) / 2 + r() * 22 * m], [s[2], s[3]], 6);
      const ox = r() * 9 * m, oy = r() * 11 * m, out = [], n = p.length / 2, grow = n > 2 ? r() * 0.5 * m : 0;
      for (let i = 0; i < n; i++) {
        const x = p[2 * i], y = p[2 * i + 1], dx = x - midX, dy = y - BASELINE;
        out.push(midX + dx * sx - dy * lean + bow * Math.sin(y / 170 + f1) * 0.7 + ox, BASELINE + dy * sy + dx * tilt + bow * Math.sin(x / 150 + f2) * 0.7 + oy);
      }
      // the last bit of a stroke is let go a little early or late
      if (grow > 0) { const e = out.length, ex = out[e - 2] - out[e - 4], ey = out[e - 1] - out[e - 3], k = Math.min(1, 45 / (Math.hypot(ex, ey) || 1)) * grow; out.push(out[e - 2] + ex * k, out[e - 1] + ey * k); }
      return out;
    })};
  }

  // A small copy of a glyph, moved down by dy.
  const small = (glyph, k, dy) => ({thin: true, a: glyph.a * k + 55, s: glyph.s.map(s => s.map((v, i) => i % 2 ? v * k + dy : v * k + 30))});

  function glyphFor(ch) {
    if (!font) throw new Error('Ink.setFont(font) must be called first');
    ch = SAME_AS[ch] || ch;
    if (ch === ' ') return {a: SPACE, s: []};
    if (DRAWN[ch]) return DRAWN[ch];
    if (RAISED.includes(ch)) return small(glyphFor(RAISED_AS[RAISED.indexOf(ch)]), 0.55, -30);
    if (LOWERED.includes(ch)) return small(glyphFor(LOWERED_AS[LOWERED.indexOf(ch)]), 0.55, 480);
    return font.glyphs[ch] || null;
  }

  const missing = text => [...new Set(plainText(text))].filter(ch => !glyphFor(ch));
  const penWidth = size => Math.max(3, size * 0.06 + 2);   // one marker: small text is a bit bolder for its size

  /* ---------- Small geometry helpers ---------- */
  const translate = (strokes, dx, dy) => strokes.map(s => ({...s, pts: s.pts.map((v, i) => v + (i % 2 ? dy : dx))}));
  const scale = (strokes, k, cx = 0, cy = 0) => strokes.map(s => ({...s, pts: s.pts.map((v, i) => i % 2 ? cy + (v - cy) * k : cx + (v - cx) * k)}));
  const moveBox = (b, dx, dy) => ({...b, x: b.x + dx, y: b.y + dy});
  const move = (layout, dx, dy) => ({
    ...moveBox(layout, dx, dy),
    strokes: translate(layout.strokes, dx, dy),
    boxes: layout.boxes.map(b => moveBox(b, dx, dy)),
    lines: layout.lines.map(l => ({...l, y: l.y + dy, baseline: l.baseline + dy, axis: l.axis + dy})),
  });

  function bounds(strokes) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const {pts} of strokes) for (let i = 0; i < pts.length; i += 2) {
      x0 = Math.min(x0, pts[i]); x1 = Math.max(x1, pts[i]);
      y0 = Math.min(y0, pts[i + 1]); y1 = Math.max(y1, pts[i + 1]);
    }
    return x0 === Infinity ? null : {x: x0, y: y0, w: x1 - x0, h: y1 - y0};
  }

  function union(boxes) {
    const x = Math.min(...boxes.map(b => b.x)), y = Math.min(...boxes.map(b => b.y));
    return {x, y, w: Math.max(...boxes.map(b => b.x + b.w)) - x, h: Math.max(...boxes.map(b => b.y + b.h)) - y};
  }

  /* ---------- Markup: {top}/{bottom} is a stacked fraction, √{x + 1} or √49 a root, ∛27 a cube root ----------
     Returns a list of characters, {top, bottom} pairs and {root, sign}s. */
  function parse(markup) {
    const out = [];
    // The text between the { at `from` and its matching }, and where it ends.
    const group = from => {
      if (markup[from] !== '{') return null;
      for (let j = from, depth = 0; j < markup.length; j++) {
        if (markup[j] === '{') depth++;
        if (markup[j] === '}' && --depth === 0) return {inside: markup.slice(from + 1, j), end: j + 1};
      }
      return null;
    };
    for (let i = 0; i < markup.length;) {
      const under = '√∛'.includes(markup[i]) && (group(i + 1) || (n => n && {inside: n, end: i + 1 + n.length})(/^\d*/.exec(markup.slice(i + 1))[0]));
      if (under) { out.push({root: under.inside, sign: markup[i]}); i = under.end; continue; }
      const top = group(i), bottom = top && markup[top.end] === '/' && group(top.end + 1);
      if (bottom) { out.push({top: top.inside, bottom: bottom.inside}); i = bottom.end; }
      else out.push(markup[i++]);
    }
    return out;
  }
  const plainText = markup => parse(String(markup)).map(p => p.root != null ? p.sign + plainText(p.root) : p.top == null ? p : `${plainText(p.top)}/${plainText(p.bottom)}`).join('');

  /* ---------- Text ----------
     First every character or fraction becomes a "piece", drawn as if its
     baseline were at 0,0. Then the pieces are placed one after another. */
  function characterPiece(ch, size, style, seed) {
    const u = size / 1000, glyph = byHand(ch, glyphFor(ch) || {a: FALLBACK_ADVANCE, s: []}, seed), wide = ch === ' ' ? glyph.a : glyph.a * NARROW, advance = (wide + TRACKING) * u;
    if (glyph.thin) style = {...style, width: style.width * THIN};
    // No two hand-written letters are alike: nudge, tilt and resize a little.
    const wobble = wobbler(seed), dx = wobble() * 9, dy = wobble() * 11, tilt = wobble() * 0.028, k = 1 + wobble() * 0.025;
    const cos = Math.cos(tilt) * k, sin = Math.sin(tilt) * k, midX = wide / 2, midY = AXIS;
    const strokes = glyph.s.map(s => {
      const pts = [];
      for (let i = 0; i < s.length; i += 2) {
        const y = s[i + 1] - midY, x = s[i] * NARROW - midX - y * SLANT;
        pts.push((midX + x * cos - y * sin + dx) * u, (midY + x * sin + y * cos + dy - BASELINE) * u);
      }
      return {pts, ...style, width: style.width * (1 + wobble() * 0.05 * MESS)};
    });
    const blank = {x: 0, y: (AXIS - BASELINE) * u, w: advance, h: (BASELINE - AXIS) * u};
    const box = bounds(strokes) || blank;   // a tilted bracket can be a little taller than the line
    return {space: ch === ' ', plain: ch, advance, strokes, boxes: [box],
      up: Math.max(BASELINE * u, -box.y), down: Math.max((BOTTOM - BASELINE) * u, box.y + box.h)};
  }

  function fractionPiece(part, size, style, seed) {
    const u = size / 1000, axis = (AXIS - BASELINE) * u, gap = FRACTION_GAP * u, side = 70 * u;
    const inner = {size: size * FRACTION_SCALE, color: style.color, width: style.width * THIN};
    let top = layoutText(part.top, {...inner, seed: seed + 'top'}), bottom = layoutText(part.bottom, {...inner, seed: seed + 'bottom'});
    const topInk = bounds(top.strokes) || top, bottomInk = bounds(bottom.strokes) || bottom;
    const barW = Math.max(topInk.w, bottomInk.w) + 160 * u, middle = side + barW / 2;
    // Use the real ink, not the line height, so the digits sit close to the bar.
    top = move(top, middle - topInk.x - topInk.w / 2, axis - gap - topInk.y - topInk.h);
    bottom = move(bottom, middle - bottomInk.x - bottomInk.w / 2, axis + gap - bottomInk.y);
    const wobble = wobbler(seed + 'bar');
    const bar = {pts: [side, axis + wobble() * 8 * u, middle, axis + wobble() * 8 * u, side + barW, axis + wobble() * 8 * u], ...style};
    return {space: false, plain: `${top.plain}/${bottom.plain}`, advance: barW + 2 * side,
      up: topInk.h + gap - axis + 40 * u, down: bottomInk.h + gap + axis + 40 * u,
      strokes: [...top.strokes, {...bar, at: top.plain.length}, ...bottom.strokes.map(s => ({...s, at: top.plain.length + 1 + s.at}))], boxes: [...top.boxes, bounds([bar]), ...bottom.boxes]};
  }

  // The hook of the root sign grows with what is under it, and its bar reaches across all of it.
  function rootPiece(part, size, style, seed) {
    const u = size / 1000, shift = part.sign === '∛' ? 110 * u : 0, hook = 330 * u + shift;   // shift: room for the small 3
    let inside = layoutText(part.root, {size, color: style.color, width: style.width, seed: seed + 'root'});
    const ink = bounds(inside.strokes) || inside, base = inside.lines[0]?.baseline || 0;
    inside = move(inside, hook + 70 * u - ink.x, -base);
    const top = Math.min(-690 * u, ink.y - base - 95 * u), low = Math.max(20 * u, ink.y + ink.h - base - 40 * u), end = hook + 70 * u + ink.w + 70 * u;
    const wobble = wobbler(seed + 'hook'), w = k => wobble() * k * u;
    const sign = {pts: [20 * u + shift, -270 * u + w(15), 85 * u + shift, -320 * u + w(12), 165 * u + shift + w(10), low, hook, top + w(8)], ...style};
    const bar = {pts: [hook, sign.pts[7], (hook + end) / 2, top + w(12), end, top + w(14)], ...style};
    // The small 3 of a cube root sits in the hook.
    const three = part.sign === '∛' ? characterPiece('³', size * 0.9, style, seed + 'three') : null, at3 = three && bounds(three.strokes);
    const index = three ? translate(three.strokes, 30 * u - at3.x, -400 * u - at3.y - at3.h) : [];
    return {space: false, plain: part.sign + inside.plain, advance: end + 60 * u, up: 70 * u - top, down: Math.max((BOTTOM - BASELINE) * u, low + 40 * u),
      strokes: [...index.map(s => ({...s, at: 0})), {...sign, at: 0}, {...bar, at: 0}, ...inside.strokes.map(s => ({...s, at: 1 + s.at}))], boxes: [bounds([...index, sign]), ...inside.boxes]};
  }

  function layoutText(markup, {size, maxWidth = Infinity, color = 'ink', width = penWidth(size), seed = markup, hang = 0}) {
    const u = size / 1000, style = {color, width}, slack = 60 * u;   // slack: ink may lean out past its advance
    const pieces = parse(String(markup)).map((p, i) => (p.root != null ? rootPiece : p.top == null ? characterPiece : fractionPiece)(p, size, style, seed + ':' + i));

    let chars = 0;
    for (const p of pieces) { p.at = chars; chars += p.plain.length; }

    // Place the pieces line by line. p.x is where each one goes.
    const rows = [];
    for (let start = 0; start < pieces.length || !rows.length;) {
      const room = maxWidth - slack;
      let x = rows.length ? hang : 0, end = start, brk = null, depth = 0;
      // Go right until something sticks out, remembering the best space to break at.
      for (; end < pieces.length; end++) {
        const p = pieces[end];
        if (p.space && end > start && !pieces[end - 1].space) {
          let gap = 1;
          while (pieces[end + gap]?.space) gap++;
          // A wide gap is best, then an ordinary space, then one just after a sign
          // like = or +, then one inside brackets. Later is better.
          const rank = gap >= 3 ? 3 : depth > 0 ? 0 : '+−=<>≤≥×÷·→'.includes(pieces[end - 1].plain) ? 1 : 2;
          if (end + gap < pieces.length && (!brk || rank >= brk.rank)) brk = {rank, at: end, next: end + gap};
        }
        if (!p.space && x + p.advance > room && brk) break;
        if (p.plain === '(') depth++;
        if (p.plain === ')') depth--;
        p.x = x; x += p.advance;
      }
      if (end < pieces.length) {                 // break: the spaces there shrink to nothing
        for (let i = brk.at; i < brk.next; i++) { pieces[i].x = pieces[brk.at].x; pieces[i].collapsed = true; }
        end = brk.next;
      }
      rows.push({pieces: pieces.slice(start, end)});
      start = end;
    }

    // Stack the lines. A line with a fraction is taller.
    const out = {strokes: [], w: 0, h: 0, plain: pieces.map(p => p.plain).join(''), boxes: [], lines: [], x: 0, y: 0, size};
    for (const row of rows) {
      // A hand doesn't keep to a straight line: it wanders up and down, and usually climbs a little.
      const r = wobbler(seed + 'line' + out.lines.length), a = r() * 3, c = r() * 3, climb = (r() * 0.01 - 0.004) * MESS, first = row.pieces[0]?.x || 0;
      const sway = (x, size, length, phase) => size * (Math.sin(x / (length * u) + phase) - Math.sin(phase));
      const drift = x => MESS * u * (sway(x - first, 20, 700, a) + sway(x - first, 11, 217, c)) + climb * (x - first);
      for (const p of row.pieces) p.dy = p.collapsed ? 0 : drift(p.x);
      const up = Math.max(BASELINE * u, ...row.pieces.map(p => p.up - p.dy)), down = Math.max((BOTTOM - BASELINE) * u, ...row.pieces.map(p => p.down + p.dy));
      const baseline = out.h + up;
      for (const p of row.pieces) {
        out.strokes.push(...translate(p.strokes, p.x, baseline + p.dy).map(s => ({...s, at: p.at + (s.at || 0)})));   // at: which character it belongs to
        for (const b of p.boxes) out.boxes.push(moveBox(p.collapsed ? {...b, x: 0, w: 0} : b, p.x, baseline + p.dy));
        if (!p.collapsed) out.w = Math.max(out.w, p.x + p.advance);
      }
      out.lines.push({y: out.h, h: up + down, baseline, axis: baseline + (AXIS - BASELINE) * u});
      out.h += up + down;
    }
    const ink = bounds(out.strokes);
    if (ink) out.w = Math.max(out.w, ink.x + ink.w);
    return out;
  }

  function partBoxes(layout, part, all = false) {
    const found = [], text = part ? plainText(part) : '';
    if (text) for (let at = layout.plain.indexOf(text); at >= 0; at = layout.plain.indexOf(text, at + text.length)) {
      found.push(union(layout.boxes.slice(at, at + text.length)));
      if (!all) break;
    }
    return found.length ? found : [{x: layout.x, y: layout.y, w: layout.w, h: layout.h}];
  }

  /* ---------- Marks ---------- */
  // Points along a smooth bend from a to b, pulled towards c.
  function bend(a, c, b, n = 10) {
    const pts = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n, s = 1 - t;
      pts.push(s * s * a[0] + 2 * s * t * c[0] + t * t * b[0], s * s * a[1] + 2 * s * t * c[1] + t * t * b[1]);
    }
    return pts;
  }

  // An oval, a bit uneven and slightly squared off (so it hugs text), that drifts outwards so its ends cross instead of meeting.
  function loop(cx, cy, rx, ry, wobble, square = 1) {
    const soften = v => Math.sign(v) * Math.abs(v) ** square;   // 1 = true oval, smaller = squarer
    const n = 48, pts = [], phase = wobble() * 3, start = -1.9 + wobble() * 0.15, turn = Math.PI * 2 + 0.45;
    for (let i = 0; i <= n; i++) {
      const t = i / n, a = start + t * turn, k = 0.98 + 0.05 * t + 0.015 * Math.sin(2 * a + phase);
      pts.push(cx + soften(Math.cos(a)) * rx * k, cy + soften(Math.sin(a)) * ry * k);
    }
    return pts;
  }

  function circle(b, seed, {color = 'red', width = 4.5} = {}) {
    return [{pts: loop(b.x + b.w / 2, b.y + b.h / 2, b.w / 2 + 10, b.h / 2 + 13, wobbler(seed), 0.72), color, width}];
  }
  function strike(b, seed, {color = 'red', width = 4.5} = {}) {
    const wobble = wobbler(seed), y = b.y + b.h * 0.45;
    return [{pts: bend([b.x - 8, y + 4 + wobble() * 3], [b.x + b.w / 2, y - 5], [b.x + b.w + 10, y + wobble() * 3]), color, width}];
  }
  // The tick is as tall as a line of text, within reason. Its right edge is at most TICK_ROOM away.
  const TICK_ROOM = 85;
  function tick(b, seed, {color = 'green', width = 6} = {}) {
    const wobble = wobbler(seed), k = Math.min(1.1, Math.max(0.6, b.h / 75)), x = b.x + b.w + 24, y = b.y + b.h * 0.42;
    const low = [x + 15 * k, y + 20 * k + wobble() * 2];
    return [{pts: [...bend([x, y], [x + 9 * k, y + 8 * k], low, 4), ...bend(low, [x + 26 * k, y - 8 * k], [x + 50 * k, y - 28 * k + wobble() * 3], 8).slice(2)], color, width}];
  }
  function underline(b, seed, {color = 'blue', width = 4.5} = {}) {
    const wobble = wobbler(seed), y = b.y + b.h + 4;
    return [{pts: bend([b.x - 2, y + wobble()], [b.x + b.w / 2, y + 5 + wobble() * 3], [b.x + b.w + 4, y + wobble() * 2], 14), color, width}];
  }
  function badge(n, cx, cy, r, {color = 'green', width = 3.5} = {}) {
    const digits = layoutText(String(n), {size: r * (n > 9 ? 1.3 : 1.65), color, width, seed: 'badge' + n}).strokes, b = bounds(digits);
    return [{pts: loop(cx, cy, r, r, wobbler('badge' + n)), color, width},
      ...translate(digits, cx - b.x - b.w / 2, cy - b.y - b.h / 2)];
  }
  // A wobbly rounded rectangle, for the box around a rule.
  function frame(b, seed, {color = 'red', width = 4} = {}) {
    const wobble = wobbler(seed), r = 18, x0 = b.x, y0 = b.y, x1 = b.x + b.w, y1 = b.y + b.h, j = () => wobble() * 3;
    return [{pts: [
      ...bend([x0 + r, y0 + 3], [(x0 + x1) / 2, y0 + 2 + j()], [x1 - r, y0 + 2], 12), ...bend([x1 - r, y0 + 2], [x1 - 2, y0 + 2], [x1 - 2, y0 + r], 6),
      ...bend([x1 - 2, y0 + r], [x1 - 4 + j(), (y0 + y1) / 2], [x1 - 3, y1 - r], 8), ...bend([x1 - 3, y1 - r], [x1 - 3, y1 - 2], [x1 - r, y1 - 2], 6),
      ...bend([x1 - r, y1 - 2], [(x0 + x1) / 2, y1 - 4 + j()], [x0 + r, y1 - 3], 12), ...bend([x0 + r, y1 - 3], [x0 + 2, y1 - 3], [x0 + 2, y1 - r], 6),
      ...bend([x0 + 2, y1 - r], [x0 + 4 + j(), (y0 + y1) / 2], [x0 + 3, y0 + r], 8), ...bend([x0 + 3, y0 + r], [x0 + 3, y0 + 1], [x0 + r + 14, y0 + 1], 6),
    ], color, width}];
  }

  /* ---------- Drawing over time ----------
     Think of the ink as one long journey for the pen. starts[i] and ends[i] say
     how far along the journey stroke i begins and ends. The gaps between are
     the pen moving through the air. */
  const lengthOf = pts => { let sum = 0; for (let i = 2; i < pts.length; i += 2) sum += Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]); return sum; };

  function make(strokes) {
    const ink = {strokes, lengths: [], starts: [], ends: [], total: 0};
    strokes.forEach((s, i) => {
      if (i) { const a = strokes[i - 1].pts, b = s.pts; ink.total += LIFT_COST * Math.hypot(b[0] - a[a.length - 2], b[1] - a[a.length - 1]); }
      const length = lengthOf(s.pts);
      ink.lengths.push(length);
      ink.starts.push(ink.total);
      ink.total += Math.max(length, s.width || 1);   // a dot has almost no length, but still takes a moment
      ink.ends.push(ink.total);
    });
    return ink;
  }

  function pointAt(stroke, f) {
    const {pts} = stroke, last = pts.length - 2;
    if (f >= 1) return [pts[last], pts[last + 1]];
    let left = Math.max(0, f) * lengthOf(pts);
    for (let i = 0; i < last; i += 2) {
      const d = Math.hypot(pts[i + 2] - pts[i], pts[i + 3] - pts[i + 1]);
      if (left <= d && d > 0) return [pts[i] + (pts[i + 2] - pts[i]) * left / d, pts[i + 1] + (pts[i + 3] - pts[i + 1]) * left / d];
      left -= d;
    }
    return [pts[last], pts[last + 1]];
  }

  const TINY = 1e-6;   // rounding errors: a pen that stops between two strokes must not leave a dot
  function at(ink, p) {
    const {strokes, starts, ends, total} = ink, n = strokes.length;
    if (!n) return {done: 0, partial: 0, pen: null, down: false};
    if (!(p > 0)) return {done: 0, partial: 0, pen: pointAt(strokes[0], 0), down: false};
    if (p >= 1) return {done: n, partial: 0, pen: pointAt(strokes[n - 1], 1), down: false};
    const here = p * total;
    let i = 0, hi = n - 1;                      // find the first stroke that isn't finished
    while (i < hi) { const mid = (i + hi) >> 1; if (ends[mid] <= here + TINY) i = mid + 1; else hi = mid; }
    if (here < starts[i]) {                     // in the air, on the way to stroke i
      const from = pointAt(strokes[i - 1], 1), to = pointAt(strokes[i], 0), t = (here - ends[i - 1]) / (starts[i] - ends[i - 1]);
      return {done: i, partial: 0, pen: [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t], down: false};
    }
    const partial = here - starts[i] < TINY ? 0 : Math.min(1, (here - starts[i]) / (ends[i] - starts[i]));
    return {done: i, partial, pen: pointAt(strokes[i], partial), down: true};
  }

  function path(stroke) {
    let d = '';
    for (let i = 0; i < stroke.pts.length; i += 2) d += `${i ? 'L' : 'M'}${stroke.pts[i].toFixed(1)} ${stroke.pts[i + 1].toFixed(1)}`;
    return d;
  }

  /* ---------- A whole board ---------- */
  const TITLE_SIZE = 88;
  const TEXT = {                                 // size at fs = 1, and marker colour
    math: {size: 64, color: 'ink'}, answer: {size: 68, color: 'green'}, note: {size: 42, color: 'blue'},
    text: {size: 46, color: 'ink'}, rule: {size: 54, color: 'ink'},
  };
  const NOTE_INDENT = 26, BADGE_R = 27, BADGE_LEFT = 54;   // a badge sits this far left of its column
  const SKETCH_GAP = 14;                         // extra air above and below a sketch
  const BIGGEST = 1.32;                          // how much text and sketches may grow when there is room
  const kindOf = write => ['graph', 'math', 'answer', 'note', 'text', 'rule'].find(k => write[k] != null);

  // Writes one item with its top left corner at 0,0. `room` is the widest it may be.
  function writeItem(item, fs, room) {
    const {kind, write, seed: id} = item, {size, color} = TEXT[kind], opts = {size: size * fs, color, seed: id};
    if (kind === 'math') return finish(layoutText(write.label ? `${write.label} = ${write.math}` : write.math, opts));
    if (kind === 'answer') return finish(layoutText(write.answer, opts));
    if (kind === 'text') return finish(layoutText(write.text, {...opts, maxWidth: room}));
    if (kind === 'note') return finish(layoutText('→ ' + write.note, {...opts, maxWidth: room, hang: layoutText('→ ', opts).w}));
    // A rule: a small red caption, the rule itself, then a box around both.
    const padX = 26, padY = 13, caption = move(layoutText('The rule', {size: size * fs * 0.6, color: 'red', seed: id + 'caption'}), padX, padY);
    const body = move(layoutText(write.rule, {...opts, maxWidth: room - 2 * padX}), padX, padY + caption.h + 6);
    const box = {x: 0, y: 0, w: Math.max(body.w, caption.w) + 2 * padX, h: body.y + body.h + padY};
    return {layout: body, box, strokes: [...caption.strokes.map(s => ({...s, at: null})), ...body.strokes, ...frame(box, id + 'frame')]};
    function finish(layout) { return {layout, box: {x: 0, y: 0, w: layout.w, h: layout.h}, strokes: layout.strokes}; }
  }

  // The graph's box: the right shape for its axes. On a wide board it has the right
  // column to itself, so it stays big even when the text has to shrink.
  function graphSize(graph, fs, colW, portrait, shared) {
    const pad = 1.6, ratio = (graph.yRange[1] - graph.yRange[0] + pad) / (graph.xRange[1] - graph.xRange[0] + pad);
    const [maxW, maxH] = portrait ? [Math.min(colW, 760 * fs), 520 * fs] : [Math.min(colW, 640), shared ? 390 : 560];   // shared: a sketch needs room below it
    const h = Math.min(maxW * ratio, maxH);
    return {w: h / ratio, h};
  }

  /* ---------- The slope graph ----------
     graph is the lesson's data: {xRange, yRange, points, drawLine, showRiseRun}.
     The pen draws it in the order a teacher would: axes, numbers, the two points,
     the line through them, then the dashed "run" and "rise" with their labels.
     Labels look for a free spot, so they don't sit on the line or on each other. */
  function graphInk(graph, box, seed = 'graph') {
    const wobble = wobbler(seed), [x0, x1] = graph.xRange, [y0, y1] = graph.yRange, pad = 0.8;
    const U = Math.min(box.w / (x1 - x0 + 2 * pad), box.h / (y1 - y0 + 2 * pad));   // board units per 1 on the graph
    const left = box.x + (box.w - (x1 - x0) * U) / 2, top = box.y + (box.h - (y1 - y0) * U) / 2;
    const X = x => left + (x - x0) * U, Y = y => top + (y1 - y) * U;
    const size = Math.min(40, Math.max(24, U * 0.5));
    const number = v => String(Math.round(v * 10) / 10).replace('-', '−');
    const line = (a, b, color, width) => ({pts: bend(a, [(a[0] + b[0]) / 2 + wobble() * 2, (a[1] + b[1]) / 2 + wobble() * 2], b, 8), color, width});
    const dashed = (a, b, color) => {
      const far = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(far / 24)), out = [];
      for (let i = 0; i < n; i++) { const f = i / n, g = (i + 0.55) / n; out.push({pts: [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[0] + (b[0] - a[0]) * g, a[1] + (b[1] - a[1]) * g], color, width: 4}); }
      return out;
    };
    // Things a label must keep clear of: small boxes along every line, and other labels.
    const taken = [];
    let names = 0;                                 // where in that list the coordinates start
    const keepClear = (a, b) => { const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 12); for (let i = 0; i <= n; i++) taken.push({x: a[0] + (b[0] - a[0]) * i / n - 7, y: a[1] + (b[1] - a[1]) * i / n - 7, w: 14, h: 14}); };
    const covered = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
    // Writes text next to a point, trying the given sides in turn ([-1,-1] is up and to the left).
    const label = (text, at, color, sides, k = 1, canSkip = false) => {
      const written = layoutText(text, {size: size * k, color, seed: seed + text}).strokes, b = bounds(written);
      let best = null;
      for (const [sx, sy] of sides) {
        const spot = {x: at[0] + sx * (b.w / 2 + 14) - b.w / 2, y: at[1] + sy * (b.h / 2 + 12) - b.h / 2, w: b.w, h: b.h};
        const outside = Math.max(0, box.x - 30 - spot.x) + Math.max(0, spot.x + spot.w - box.x - box.w - 30) + Math.max(0, box.y - 20 - spot.y) + Math.max(0, spot.y + spot.h - box.y - box.h - 20);
        const cost = taken.reduce((sum, t) => sum + covered(spot, t), 0) + outside * 200;
        if (!best || cost < best.cost - 1) best = {cost, spot};
      }
      if (canSkip && taken.slice(names).some(t => overlaps(best.spot, t, 5))) return [];   // no clear place: better no number
      taken.push(best.spot);
      return translate(written, best.spot.x - b.x, best.spot.y - b.y);
    };
    const AROUND = [[-1, -1], [1, 1], [1, -1], [-1, 1], [0, -1], [0, 1], [1, 0], [-1, 0]];

    // Work out where everything goes first, so labels know what to avoid.
    const [a, b] = graph.points, slope = a && b ? (b.y - a.y) / (b.x - a.x) : 0;
    const ax = y0 <= 0 && y1 >= 0 ? 0 : y0, ay = x0 <= 0 && x1 >= 0 ? 0 : x0;        // where the axes cross
    const xAxis = [[X(x0) - U * 0.4, Y(ax)], [X(x1) + U * 0.4, Y(ax)]], yAxis = [[X(ay), Y(y0) + U * 0.4], [X(ay), Y(y1) - U * 0.4]];
    keepClear(...xAxis); keepClear(...yAxis);
    let through = null;
    if (graph.drawLine && a && b) {
      let lx = x0, rx = x1;
      if (slope) { const xa = (y0 - a.y) / slope + a.x, xb = (y1 - a.y) / slope + a.x; lx = Math.max(x0, Math.min(xa, xb)); rx = Math.min(x1, Math.max(xa, xb)); }
      through = [[X(lx), Y(slope * (lx - a.x) + a.y)], [X(rx), Y(slope * (rx - a.x) + a.y)]];
      keepClear(...through);
    }
    const corner = a && b ? [X(b.x), Y(a.y)] : null, steps = graph.showRiseRun && corner;
    if (steps) { keepClear([X(a.x), Y(a.y)], corner); keepClear(corner, [X(b.x), Y(b.y)]); }

    // The points' coordinates choose their places before the small numbers on the axes do.
    names = taken.length;
    const coordinates = graph.points.map(q => label(`(${number(q.x)}, ${number(q.y)})`, [X(q.x), Y(q.y)], 'blue', slope < 0 ? [[1, -1], [-1, 1], ...AROUND] : AROUND));

    // 1. Axes with arrowheads, a tick at every whole number and a number at every second one.
    const strokes = [], name = (part, list) => list.map(s => ({...s, at: part})), grey = 'muted', head = U * 0.22;
    strokes.push(line(...xAxis, grey, 3), {pts: [xAxis[1][0] - head, xAxis[1][1] - head * 0.7, ...xAxis[1], xAxis[1][0] - head, xAxis[1][1] + head * 0.7], color: grey, width: 3});
    strokes.push(line(yAxis[0], yAxis[1], grey, 3), {pts: [yAxis[1][0] - head * 0.7, yAxis[1][1] + head, ...yAxis[1], yAxis[1][0] + head * 0.7, yAxis[1][1] + head], color: grey, width: 3});
    const onPoint = (x, y) => graph.points.some(q => q.x === x && q.y === y);
    for (let x = Math.ceil(x0); x <= x1; x++) {
      if (x === ay) continue;
      strokes.push({pts: [X(x), Y(ax) - 6, X(x), Y(ax) + 6], color: grey, width: 2.5});
      if (x % 2 === 0 && !onPoint(x, ax)) strokes.push(...label(number(x), [X(x), Y(ax) + 4], grey, [[0, 1], [-1, 1], [1, 1], [0, -1]], 0.8, true));
    }
    for (let y = Math.ceil(y0); y <= y1; y++) {
      if (y === ax) continue;
      strokes.push({pts: [X(ay) - 6, Y(y), X(ay) + 6, Y(y)], color: grey, width: 2.5});
      if (y % 2 === 0 && !onPoint(ay, y)) strokes.push(...label(number(y), [X(ay) - 2, Y(y)], grey, [[-1, 0], [-1, 0.8], [-1, -0.8], [1, 0.8], [1, -0.8]], 0.8, true));
    }
    // 2. The points: a fat dot and its coordinates.
    graph.points.forEach((q, i) => strokes.push(...name(i ? 'second' : 'first', [{pts: loop(X(q.x), Y(q.y), 4, 4, wobble), color: 'blue', width: 9}, ...coordinates[i]])));
    // 3. The line through them.
    if (through) strokes.push(...name('line', [line(...through, 'ink', 5)]));
    // 4. Run (across), then rise (up or down), each with its size.
    if (steps) {
      strokes.push(...name('run', dashed([X(a.x), Y(a.y)], corner, 'red')));
      strokes.push(...name('run', label('run ' + number(b.x - a.x), [(X(a.x) + corner[0]) / 2, corner[1]], 'red', slope < 0 ? [[0, -1], [0, 1]] : [[0, 1], [0, -1]])));
      strokes.push(...name('rise', dashed(corner, [X(b.x), Y(b.y)], 'red')));
      strokes.push(...name('rise', label('rise ' + number(b.y - a.y), [corner[0], (corner[1] + Y(b.y)) / 2], 'red', [[1, 0], [-1, 0]])));
    }
    return strokes;
  }

  /* ---------- Sketches ----------
     The lesson's "draw" data (see the top of this file) as pen strokes. A hand is
     never exact: lines bend a little, and corners run past the point where they meet. */
  const SKETCH_LINE = 5, LABEL_SIZE = 40, HATCH_GAP = 17;
  // Each shape turns its numbers into outlines: lists of points, before any wobble.
  const pairs = v => { const out = []; for (let i = 0; i + 1 < v.length; i += 2) out.push([v[i], v[i + 1]]); return out; };
  const oval = ([cx, cy, rx, ry = rx]) => Array.from({length: 40}, (_, i) => [cx + rx * Math.cos(i * Math.PI / 20), cy + ry * Math.sin(i * Math.PI / 20)]);
  const corners = ([x, y, w, h]) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
  function arcPoints([cx, cy, r, from, to]) {
    const n = Math.max(4, Math.ceil(Math.abs(to - from) / 8));
    return Array.from({length: n + 1}, (_, i) => { const a = (from + (to - from) * i / n) * Math.PI / 180; return [cx + r * Math.cos(a), cy - r * Math.sin(a)]; });
  }
  // A smooth line through all the points (a Catmull-Rom spline).
  function smooth(points) {
    if (points.length < 3) return points;
    const out = [points[0]], n = 10;
    for (let i = 0; i + 1 < points.length; i++) {
      const [a, b, c, d] = [points[i - 1] || points[i], points[i], points[i + 1], points[i + 2] || points[i + 1]];
      for (let j = 1; j <= n; j++) {
        const t = j / n;
        out.push([0, 1].map(k => 0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t * t * t)));
      }
    }
    return out;
  }
  // Cuts a line into dashes.
  function dashes(pts, on = 14, off = 11) {
    const total = lengthOf(pts);
    if (!total) return [pts];   // a line with no length can't be cut up
    const n = Math.max(1, Math.round((total + off) / (on + off))), step = (total + off) / n, stroke = {pts}, out = [];
    for (let i = 0; i < n; i++) {
      const from = i * step / total, to = Math.min(1, (i * step + step - off) / total), dash = [];
      for (let j = 0; j <= 3; j++) dash.push(...pointAt(stroke, from + (to - from) * j / 3));
      out.push(dash);
    }
    return out;
  }
  // Slanted lines that fill an outline, drawn to and fro.
  function hatching(outline, gap) {
    const slant = ([x, y]) => (x + y) / Math.SQRT2, along = ([x, y]) => (x - y) / Math.SQRT2;
    const far = outline.map(slant), out = [];
    for (let s = Math.min(...far) + gap * 0.7; s < Math.max(...far) - gap * 0.3; s += gap) {
      const hits = [];
      outline.forEach((a, i) => {
        const b = outline[(i + 1) % outline.length], sa = slant(a), sb = slant(b);
        if ((sa <= s) !== (sb <= s)) hits.push(along(a) + (along(b) - along(a)) * (s - sa) / (sb - sa));
      });
      hits.sort((a, b) => a - b);
      for (let i = 0; i + 1 < hits.length; i += 2) {
        const ends = [hits[i] + 3, hits[i + 1] - 3];
        if (ends[1] - ends[0] < 4) continue;
        if (out.length % 2) ends.reverse();
        out.push(ends.flatMap(t => [(s + t) / Math.SQRT2, (s - t) / Math.SQRT2]));
      }
    }
    return out;
  }

  const SHAPES = ['line', 'arrow', 'rect', 'circle', 'ellipse', 'arc', 'poly', 'curve', 'label'];

  function sketchInk(draw, box, seed = 'sketch') {
    const k = box.w / draw.size[0], strokes = [], width = Math.max(3, SKETCH_LINE * Math.min(1, k));
    const place = ([x, y]) => [box.x + x * k, box.y + y * k];
    draw.shapes.forEach((shape, n) => {
      const first = strokes.length;
      const kind = SHAPES.find(s => shape[s] != null), v = shape[kind], color = shape.color || 'ink', wobble = wobbler(`${seed}:${n}`);
      const add = (pts, w = width) => { for (const p of shape.dashed ? dashes(pts) : [pts]) strokes.push({pts: p, color, width: w}); };
      // One side from a to b. It bends a little, more so when it is long.
      const side = (a, b) => { const loose = Math.min(4, Math.hypot(b[0] - a[0], b[1] - a[1]) * 0.02); return bend(a, [(a[0] + b[0]) / 2 + wobble() * loose, (a[1] + b[1]) / 2 + wobble() * loose], b, 8); };
      const chain = points => points.slice(1).flatMap((b, i) => side(points[i], b).slice(i ? 2 : 0));
      const shake = (p, by = 1.5) => [p[0] + wobble() * by, p[1] + wobble() * by];
      const closed = points => {                     // the last side runs a little past the first corner
        const [a, b] = [points[points.length - 1], points[0]], d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, over = Math.min(5, d * 0.06);
        const out = points.map(p => shake(p)), end = [b[0] + (b[0] - a[0]) / d * over, b[1] + (b[1] - a[1]) / d * over];
        return chain([...out, end]);
      };
      const head = (from, tip) => {
        const a = Math.atan2(tip[1] - from[1], tip[0] - from[0]), size = 17 * Math.min(1.1, Math.max(0.7, k));
        const wing = turn => [tip[0] - size * Math.cos(a + turn), tip[1] - size * Math.sin(a + turn)];
        strokes.push({pts: [...shake(wing(0.55)), ...tip, ...shake(wing(-0.55))], color, width});
      };

      let outline = null;                            // what hatching fills
      if (kind === 'label') {
        const size = (shape.size || LABEL_SIZE) * k, text = layoutText(v, {size, color, seed: `${seed}:${n}`}), ink = bounds(text.strokes);
        if (!ink) return;
        const [x, y] = place(shape.at), row = text.lines[0];
        // Centred on the middle of the digits (or on the bar of a fraction), whatever the letters' tails do.
        const middle = v.includes('}/{') ? row.axis : row.baseline - size * 0.33;
        // Next to an edge, letters that came out a bit big are moved in, so they stay in the sketch's box.
        const within = (v, size, from, room) => size > room ? v : Math.min(from + room - size, Math.max(from, v));
        strokes.push(...translate(text.strokes, within(x - ink.w / 2, ink.w, box.x, box.w) - ink.x, within(y - middle + ink.y, ink.h, box.y, box.h) - ink.y));
      } else if (kind === 'rect') { outline = corners(v).map(place); add(closed(outline)); }
      else if (kind === 'circle' || kind === 'ellipse') {
        const [cx, cy] = place(v), rx = v[2] * k, ry = (v[3] ?? v[2]) * k;
        outline = oval([cx, cy, rx, ry]); add(loop(cx, cy, rx, ry, wobble));
      } else if (kind === 'poly') {
        const points = pairs(v).map(place);
        if (shape.closed) { outline = points; add(closed(points)); } else add(chain(points.map(p => shake(p))));
      } else if (kind === 'line') add(chain(pairs(v).map(p => shake(place(p)))));
      else if (kind === 'curve') add(smooth(pairs(v).map(place)).flat());
      else if (kind === 'arc') add(arcPoints(v).map(place).flat());
      else if (kind === 'arrow') {
        const points = pairs(v).map(place), pts = points.length > 2 ? smooth(points).flat() : side(...points), e = pts.length;
        add(pts);
        // Aim each head along the last bit of the line, not at the wobble of the very end.
        const back = Math.min(e - 2, 6);
        head([pts[e - 2 - back], pts[e - 1 - back]], [pts[e - 2], pts[e - 1]]);
        if (shape.both) head([pts[back], pts[back + 1]], [pts[0], pts[1]]);
      }
      if (shape.hatch && outline) for (const pts of hatching(outline, HATCH_GAP * k)) strokes.push({pts, color, width: width * 0.6});
      for (let i = first; i < strokes.length; i++) strokes[i].at = n;
    });
    return strokes;
  }

  // A sketch's box. It grows and shrinks along with the text.
  function sketchSize(draw, fs, colW, portrait) {
    const [w, h] = draw.size, k = Math.min(portrait ? fs * 0.95 : fs, colW / w);
    return {w: w * k, h: h * k};
  }

  /* ---------- Looks ----------
     A part of a lesson can be sketched in several ways: "draw" is the first look,
     "draw2" the second, "draw3" the third. Each replay shows the next one. */
  const drawKey = look => look ? 'draw' + (look + 1) : 'draw';
  const sketchOf = (beat, look = 0) => beat[drawKey(look)] || null;
  function looks(segment) {
    let n = 1;
    while (segment.steps.some(step => step.beats.some(beat => beat[drawKey(n)]))) n++;
    return n;
  }
  // A beat's doodle. If it is a list, every look gets the next one from it.
  const doodleOf = (beat, look = 0) => Array.isArray(beat.doodle) ? beat.doodle[look % beat.doodle.length] : beat.doodle || null;

  /* ---------- Doodles ----------
     Small extras a teacher adds in the margin. Stars, faces and notes look for a free
     spot near their target. If there is none, they are left out: the maths comes first. */
  const DOODLES = {star: 'green', smile: 'blue', bang: 'red', note: 'red', rays: 'green', wave: 'blue'};
  const NOTE_SIZE = 38, NOTE_WIDTH = 340, REACH = 340, MARGIN = 26;
  const overlaps = (a, b, pad) => a.x < b.x + b.w + pad && b.x < a.x + a.w + pad && a.y < b.y + b.h + pad && b.y < a.y + a.h + pad;

  function star(cx, cy, r, wobble) {               // five lines without lifting the pen
    const pts = [];
    for (let i = 0; i <= 5; i++) { const a = -Math.PI / 2 + i * Math.PI * 4 / 5, k = r * (1 + wobble() * 0.12); pts.push([cx + k * Math.cos(a), cy + k * Math.sin(a)]); }
    return [pts.slice(1).flatMap((q, i) => bend(pts[i], [(pts[i][0] + q[0]) / 2 + wobble() * 2, (pts[i][1] + q[1]) / 2 + wobble() * 2], q, 6).slice(i ? 2 : 0))];
  }
  function smile(cx, cy, r, wobble) {
    const eye = x => [cx + x * r, cy - r * 0.38, cx + x * r + wobble(), cy - r * 0.1];
    return [loop(cx, cy, r, r * 0.96, wobble), eye(-0.32), eye(0.34), bend([cx - r * 0.5, cy + r * 0.24], [cx + wobble() * 3, cy + r * 0.88], [cx + r * 0.52, cy + r * 0.2], 10)];
  }
  function bang(cx, cy, r, wobble) {               // !!
    return [-0.4, 0.4].flatMap(x => { const at = cx + x * r + wobble() * 2, lean = 5 + wobble() * 2; return [[at + lean, cy - r, at, cy + r * 0.45], [at - 1, cy + r * 0.92, at, cy + r]]; });
  }
  function rays(b, wobble) {                       // short lines bursting from the top corners
    const out = [];
    for (const side of [-1, 1]) for (const a of [25, 52, 80]) {
      const t = a * Math.PI / 180, x = side < 0 ? b.x - 4 : b.x + b.w + 4, y = b.y + 2, from = 9 + wobble() * 2, to = 27 + wobble() * 5;
      out.push([x + side * Math.cos(t) * from, y - Math.sin(t) * from, x + side * Math.cos(t) * to, y - Math.sin(t) * to]);
    }
    return out;
  }
  function wave(b, wobble) {                       // a wavy line below
    const n = Math.max(3, Math.round(b.w / 26)), pts = [];
    for (let i = 0; i <= n * 6; i++) pts.push(b.x + b.w * i / (n * 6), b.y + b.h + 7 + Math.sin(i / 6 * Math.PI * 2) * 4.5 + wobble() * 0.4);
    return [pts];
  }

  // The free spot of size w by h nearest to b, or null. extra(spot) can refuse a spot by returning Infinity, or make it less wanted.
  function freeSpot(b, w, h, taken, {w: W, h: H}, extra = () => 0) {
    let best = null;
    for (let y = b.y - h - 200; y <= b.y + b.h + 200; y += 14) for (let x = b.x - w - REACH; x <= b.x + b.w + REACH; x += 18) {
      const spot = {x, y, w, h};
      if (x < MARGIN || y < MARGIN || x + w > W - MARGIN || y + h > H - MARGIN) continue;
      const gapX = Math.max(0, x - b.x - b.w, b.x - x - w), gapY = Math.max(0, y - b.y - b.h, b.y - y - h);
      const cost = Math.hypot(gapX, gapY * 1.3) + (x < b.x ? 110 : 0) + (Math.abs(y + h / 2 - b.y - b.h / 2) > b.h * 0.4 ? 55 : 0) + Math.abs(y + h / 2 - b.y - b.h / 2) * 0.3;   // to the right and level is best
      if (cost > REACH || (best && cost >= best.cost) || taken.some(t => overlaps(spot, t, 14))) continue;
      const more = extra(spot);
      if (cost + more < (best ? best.cost : Infinity)) best = {spot, cost: cost + more};
    }
    return best && best.spot;
  }

  // Strokes for one doodle at box b, or null if there is no room. taken: boxes to keep clear of.
  const CROWDED = 90;
  function doodleInk(doodle, b, taken, board, seed) {
    const kind = Object.keys(DOODLES).find(k => doodle[k]), wobble = wobbler(seed), color = doodle.color || DOODLES[kind];
    const ink = (lines, width = 4) => lines.map(pts => ({pts, color, width}));
    if (kind === 'wave') return ink(wave(b, wobble));
    if (kind === 'rays') { const strokes = ink(rays(b, wobble)); return strokes.some(s => taken.some(t => t.of !== b.of && overlaps(bounds([s]), t, 2))) ? null : strokes; }
    if (kind !== 'note') {
      const r = kind === 'bang' ? 24 : 27, spot = freeSpot(b, 2 * r, 2 * r, taken, board);
      return spot && ink({star, smile, bang}[kind](spot.x + r, spot.y + r, r, wobble));
    }
    // A short note with a bent arrow to what it is about.
    const text = layoutText(doodle.text, {size: NOTE_SIZE, color, maxWidth: NOTE_WIDTH, seed}), size = bounds(text.strokes);
    const arrow = spot => {
      const cx = spot.x + spot.w / 2, cy = spot.y + spot.h / 2, tx = Math.min(b.x + b.w, Math.max(b.x, cx)), ty = Math.min(b.y + b.h, Math.max(b.y, cy));
      const beside = spot.x > b.x + b.w || spot.x + spot.w < b.x;
      const to = beside ? [spot.x > b.x ? b.x + b.w + 12 : b.x - 12, Math.min(b.y + b.h * 0.8, Math.max(b.y + b.h * 0.2, cy))] : [tx, spot.y > b.y ? b.y + b.h + 10 : b.y - 10];
      const from = beside ? [spot.x > b.x ? spot.x - 10 : spot.x + spot.w + 10, cy] : [Math.min(spot.x + spot.w - 10, Math.max(spot.x + 10, tx)), spot.y > b.y ? spot.y - 8 : spot.y + spot.h + 8];
      const dx = to[0] - from[0], dy = to[1] - from[1], far = Math.hypot(dx, dy);
      return {far, pts: bend(from, [from[0] + dx / 2 + dy * 0.22, from[1] + dy / 2 - dx * 0.22], to, 12)};
    };
    const others = taken.filter(t => t.of !== b.of);
    const spot = freeSpot(b, size.w, size.h, taken, board, at => {
      const {far, pts} = arrow(at);
      if (far < 34) return Infinity;
      for (let i = 0; i < pts.length; i += 2) if (overlaps({x: pts[i], y: pts[i + 1], w: 0, h: 0}, {x: at.x, y: at.y, w: size.w, h: size.h}, 3)) return Infinity;   // not through its own words
      for (let i = 0; i < pts.length; i += 2) if (others.some(t => overlaps({x: pts[i], y: pts[i + 1], w: 0, h: 0}, t, 5))) return Infinity;
      const row = {x: at.x - 50, y: at.y, w: size.w + 100, h: size.h};   // on one row with other writing it should keep some distance, or they read as one line
      return Math.abs(far - 80) * 0.6 + (others.some(t => overlaps(row, t, 0)) ? CROWDED : 0);
    });
    if (!spot) return null;
    const {pts} = arrow(spot), e = pts.length, a = Math.atan2(pts[e - 1] - pts[e - 5], pts[e - 2] - pts[e - 6]);
    const wing = turn => [pts[e - 2] - 16 * Math.cos(a + turn), pts[e - 1] - 16 * Math.sin(a + turn)];
    return [...translate(text.strokes, spot.x - size.x, spot.y - size.y), ...ink([pts, [...wing(0.55), pts[e - 2], pts[e - 1], ...wing(-0.55)]])];
  }

  /* Items flow down the left column, then into the right one. Graphs and sketches go
     at the top of the right column (on a tall board: in line with the text). If
     anything sticks out, everything is tried again slightly smaller. The biggest size
     that fits wins, and room left over becomes space between the lines and the steps.
     A step stays together in one column, unless that would make everything too small. */
  function layoutSegment(segment, dims) {
    const {w: W, h: H, portrait, look = 0, take = 0} = dims;
    const seedOf = id => take ? id + '~' + take : id;   // another take: the same words, written by hand once more
    const columns = portrait ? [{x: 120, w: 820}] : [{x: 130, w: 780}, {x: 1000, w: 710}];
    const top = 172, bottom = H - 45, last = columns.length - 1;

    // Title, as big as fits on one line, and its underline.
    const titleAt = size => layoutText(segment.title, {size, seed: seedOf(segment.id + 'title')});
    const wide = titleAt(TITLE_SIZE).w, room = W - 140;
    const titleText = move(titleAt(TITLE_SIZE * Math.min(1, room / wide)), 70, 30);
    const line = underline({x: 70, y: 0, w: titleText.w, h: titleText.lines[0].baseline + 26}, seedOf(segment.id + 'underline'), {color: 'ink', width: 5});
    const title = {ink: make([...titleText.strokes, ...line]), box: union([titleText, bounds(line)]), layout: titleText};
    // Next to a short title there is room, so the right column can start higher up.
    const beside = !portrait && title.box.x + title.box.w < columns[last].x - BADGE_LEFT - BADGE_R - 40;

    // What has to be written, and which mark goes with which item.
    const list = [], marks = [], doodles = [], additions = [], byName = {};   // additions: drawings that go `into` an earlier one
    segment.steps.forEach((step, s) => {
      let first = true;
      step.beats.forEach((beat, b) => {
        const id = `${segment.id}-${s}-${b}`;
        if (beat.write) {
          const item = {id, seed: seedOf(id), step: s, first, kind: kindOf(beat.write), write: beat.write};
          list.push(item); first = false;
          if (beat.write.id) byName[beat.write.id] = item;
        }
        const drawing = sketchOf(beat, look), doodle = doodleOf(beat, look);
        if (doodle) doodles.push({id: id + '-k', step: s, doodle});
        if (drawing) {
          const sketch = {id: id + '-d', seed: seedOf(id + '-d'), step: s, first: false, kind: 'sketch', draw: drawing};
          if (drawing.into) additions.push(sketch);
          else { list.push({...sketch, first}); first = false; }
        }
        if (beat.mark) { const kind = ['circle', 'strike', 'tick', 'underline'].find(k => beat.mark[k]); marks.push({id: id + '-m', step: s, kind, mark: beat.mark}); }
      });
    });
    const ticked = new Set(marks.filter(m => m.kind === 'tick').map(m => byName[m.mark.tick]));

    const picture = item => item.kind === 'graph' || item.kind === 'sketch', shared = look > 0 && list.some(i => i.kind === 'sketch');

    const sizeOf = (item, fs) => item.kind === 'sketch' ? sketchSize(item.draw, fs, columns[last].w, portrait) : graphSize(item.write.graph, fs, columns[last].w, portrait, shared);

    // One attempt at a given text scale. loose adds air between lines, and more between steps.
    // With whole, a step that doesn't fit below the others starts the next column.
    function attempt(fs, loose, whole) {
      const gap = (12 + 8 * loose) * fs, stepGap = 26 * loose * fs;   // stepGap comes on top, above a new step
      const y = columns.map((_, i) => i && beside ? 75 : top), tops = [...y], items = [];
      let column = 0, fits = true;
      // On a wide board sketches may be a bit smaller than the text, if they are what fills the column.
      let sketchFs = fs;
      const sketchesFit = k => tops[last] + list.filter(picture).reduce((sum, i) => sum + sizeOf(i, k).h + 2 * SKETCH_GAP * fs + gap + stepGap, 0) <= bottom;
      while (!portrait && sketchFs > 0.9 && !sketchesFit(sketchFs)) sketchFs *= 0.97;
      const place = (item, col, size, piece) => {
        const dx = columns[col].x + (item.kind === 'note' ? NOTE_INDENT : 0) + (picture(item) ? (columns[col].w - size.w) / 2 : 0);
        const dy = y[col] + (item.first && y[col] > tops[col] ? stepGap : 0) + (item.kind === 'sketch' ? SKETCH_GAP * fs : 0), box = {x: dx, y: dy, w: size.w, h: size.h};
        y[col] = dy + size.h + (item.kind === 'sketch' ? SKETCH_GAP * fs : 0) + gap;
        if (dy + size.h > bottom) fits = false;
        const strokes = piece ? translate(piece.strokes, dx, dy) : item.kind === 'sketch' ? sketchInk(item.draw, box, item.seed) : graphInk(item.write.graph, box, item.seed);
        items.push({...item, col, box, ink: make(strokes), layout: piece ? move(piece.layout, dx, dy) : null});
      };
      const placePicture = item => place(item, last, sizeOf(item, sketchFs), null);
      if (!portrait) list.filter(picture).forEach(placePicture);
      for (const item of list) {
        if (picture(item)) { if (portrait) placePicture(item); continue; }
        const space = col => columns[col].w - (item.kind === 'note' ? NOTE_INDENT : 0) - (ticked.has(item) ? TICK_ROOM : 0);
        if (whole && item.first && column < last && y[column] > tops[column]) {
          const step = list.filter(i => i.step === item.step && !picture(i)), need = step.reduce((sum, i) => sum + writeItem(i, fs, space(column)).box.h + gap, stepGap - gap);
          if (y[column] + need > bottom) column++;
        }
        let piece = writeItem(item, fs, space(column));
        if (whole && !item.first && y[column] + piece.box.h > bottom) fits = false;
        // A formula broken in two is hard to read (at a wide gap it is fine): rather a size smaller.
        if (whole && item.kind === 'text' && piece.layout.lines.length > 1 && !/ {3}/.test(item.write.text)) fits = false;
        if (y[column] + (item.first ? stepGap : 0) + piece.box.h > bottom && column < last) piece = writeItem(item, fs, space(++column));
        if (piece.box.w > space(column)) fits = false;
        place(item, column, piece.box, piece);
      }
      items.sort((a, b) => list.findIndex(i => i.id === a.id) - list.findIndex(i => i.id === b.id));
      return {fs, fits, items};
    }
    const search = (whole, smallest) => {
      for (let fs = BIGGEST; fs > smallest; fs *= 0.96) if (attempt(fs, fs > 1 ? 0.5 : 0, whole).fits) {
        for (const loose of [1.5, 1, 0.5]) { const roomy = attempt(fs, loose, whole); if (roomy.fits) return roomy; }
        return attempt(fs, 0, whole);
      }
      return null;
    };
    const result = search(true, 0.95) || search(false, 0.4) || attempt(0.4, 0, false), fs = result.fs;

    // Step numbers, level with the first line of each step.
    const badges = result.items.filter(i => i.first && i.step > 0).map(i => {
      const cx = (picture(i) ? i.box.x : columns[i.col].x) - BADGE_LEFT;
      const cy = i.layout ? i.layout.lines[0].axis : i.box.y + 35 * fs, strokes = badge(i.step, cx, cy, BADGE_R);
      return {step: i.step, box: bounds(strokes), ink: make(strokes)};
    });

    // Drawings that go into an earlier sketch use its box and its size.
    const sketches = result.items.filter(i => i.kind === 'sketch');
    for (const more of additions) {
      const target = sketches.find(k => k.draw.id === more.draw.into && !k.draw.into);
      if (target) sketches.push({...more, box: target.box, ink: make(sketchInk({...more.draw, size: target.draw.size}, target.box, more.seed))});
    }
    const order = segment.steps.flatMap((step, s) => step.beats.map((_, b) => `${segment.id}-${s}-${b}-d`));
    sketches.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));

    // Marks, measured against the finished items.
    const draw = {circle, strike, tick, underline}, drawn = [];
    for (const {id, step, kind, mark} of marks) {
      const target = kind && result.items.find(i => i.write?.id === mark[kind]);
      if (!target) continue;
      const boxes = target.layout && mark.part ? partBoxes(target.layout, mark.part, mark.all) : [target.box];
      const strokes = boxes.flatMap((b, n) => draw[kind](b, seedOf(id + n), mark.color ? {color: mark.color} : {}));
      if (!strokes.length) continue;   // e.g. a part that is only spaces
      drawn.push({id, step, target: target.id, kind, color: strokes[0].color, ink: make(strokes)});
    }

    // Doodles, in what is left of the board. Everything else is already in its place.
    const taken = [title.box, ...badges.map(b => b.box), ...drawn.map(m => ({...bounds(m.ink.strokes), of: m.kind === 'tick' ? null : m.target}))], extras = [];
    for (const item of result.items) {
      if (picture(item) || item.kind === 'rule') taken.push({...item.box, of: item.id});
      else for (const line of item.layout.lines) {
        const row = item.layout.boxes.filter(b => b.y + b.h > line.y && b.y < line.y + line.h && b.w);
        if (row.length) taken.push({...union(row), of: item.id});
      }
    }
    for (const {id, step, doodle} of doodles) {
      const kind = Object.keys(DOODLES).find(k => doodle[k]), target = result.items.find(i => (i.write?.id || i.draw?.id) === doodle[kind]);
      if (!target) continue;
      const box = {...(target.layout && doodle.part ? partBoxes(target.layout, doodle.part)[0] : target.layout ? union(target.layout.boxes.filter(b => b.w)) : target.box), of: target.id};
      const strokes = doodleInk(doodle, box, taken, dims, seedOf(id));
      if (!strokes) continue;
      extras.push({id, step, target: target.id, kind, box: bounds(strokes), ink: make(strokes)});
      taken.push(...(kind === 'note' ? [bounds(strokes.slice(0, -2)), bounds(strokes.slice(-2))] : [bounds(strokes)]));
    }
    return {fs, fits: result.fits, title, badges, marks: drawn, doodles: extras,
      sketches: sketches.map(({id, step, first, draw, box, ink}) => ({id, step, first, draw, box, ink})),
      items: result.items.filter(i => i.kind !== 'sketch').map(({col, seed, ...item}) => item)};
  }

  /* ---------- The question before a step ----------
     Where the notes go: the question, and below or beside it the two choices and a small link. They
     cover as little as possible of what is on the board already, and stay near the place where the step
     will be written. scale: how many screen pixels a board unit is, to keep things readable on a phone.
     Returns {hint, x, y, w, h: the whole group, ask: the question, notes: [{key, x, y, w, h}], link, size, wide, hidden}.
     Everything inside the group counts from x, y. hidden: how bad it is what the group covers (0: nothing). */
  function layoutQuestion(layout, {step, prompt, choice, order = ['right', 'wrong'], w: W, h: H, scale = 1}) {
    // The question fits on a square note, or on a flat one with a single line.
    // hint: the small print below it. On a phone it would be too small to read, so there it makes room for the lesson.
    const hint = !choice || 22 * scale >= 9;
    const askNote = wide => { const t = layoutText(prompt, {size: 44, maxWidth: wide}); return {size: 44, wide, w: Math.max(hint ? 520 : 440, t.w + 60), h: t.h + (hint ? 82 : 46)}; };
    const asks = [askNote(460), askNote(W - 160)], sizes = [];
    let size, wide, link, make = () => [];
    if (!choice) sizes.push({ask: asks[0], w: asks[0].w, h: asks[0].h, spots: []});
    else {
      size = Math.min(56, Math.max(13 / scale, order.some(k => choice[k].includes('{')) ? 54 : 40));
      wide = Math.min(size * 10, (W - 60 - 26) / 2 - 56);
      const texts = order.map(k => layoutText(choice[k], {size, maxWidth: wide})), g = 26;
      const w = Math.max(300, ...texts.map(t => t.w)) + 56, h = Math.max(...texts.map(t => t.h)) + (hint ? 48 : 32);
      const small = Math.min(51, Math.max(24, 12 / scale)), last = small * 1.7 + 14;
      make = spots => spots.map(([x, y], i) => ({key: order[i], x, y, w, h}));
      const add = (ask, spots, y) => sizes.push({ask, w: Math.max(ask.w, small * 10.5 + 2, ...spots.map(q => q[0] + w)), h: Math.max(y + last, ...spots.map(q => q[1] + h)), spots, link: {x: 2, y: y + 12, w: small * 10.5, h: small * 1.7, size: small}});
      const flat = ask => sizes.push({ask, w: Math.max(ask.w + g + small * 10.5, 2 * w + g), h: ask.h + g + h, spots: [[0, ask.h + g], [w + g, ask.h + g]],
        link: {x: ask.w + g, y: ask.h - small * 1.7 - 8, w: small * 10.5, h: small * 1.7, size: small}});
      for (const ask of asks) add(ask, [[0, ask.h + g], [w + g, ask.h + g]], ask.h + g + h);       // side by side below the question
      const [ask] = asks;
      add(ask, [[0, ask.h + g], [0, ask.h + 2 * g + h]], ask.h + 2 * (g + h));                       // all three in a column
      add(ask, [[ask.w + g, 0], [ask.w + 2 * g + w, 0]], Math.max(ask.h, h));                        // all three in a row
      const next = Math.max(ask.w, small * 10.5 + 2) + g;
      add(ask, [[next, 0], [next, h + g]], ask.h);                                                   // the choices in a column beside it
      flat(ask);                                                                                     // side by side below the question, with the link beside it: the flattest
    }
    // Some boards are nearly full. Then an old drawing may be covered, but not the lines that lead to the answer.
    const taken = [], cover = (things, worth) => things.forEach(t => { const b = t.step < step && bounds(t.ink.strokes); if (b) taken.push({...b, worth: worth(t)}); });
    cover([{...layout.title, step: -1}], () => 1);
    cover(layout.items, t => t.step === step - 1 ? 25 : 2);
    cover(layout.sketches, () => 0.6); cover(layout.marks, () => 0.3); cover(layout.doodles, () => 0.15); cover(layout.badges, () => 0.3);
    const next = {...(layout.items.find(i => i.step === step)?.box || {x: 130, y: H - 260})};
    const lift = scale < 0.4 ? 60 : 0;   // on a phone the notes sit a bit higher, and away from the bottom edge, if there's room
    next.y -= lift;
    let best = null;
    sizes.filter((s, i) => (s.w <= W - 40 && s.h <= H - 20) || i === 0).forEach((s, rank) => {
      const right = Math.max(20, W - s.w - 24), low = Math.max(10, H - s.h - 12);
      const parts = [{x: 0, y: 0, w: s.ask.w, h: s.ask.h}, ...make(s.spots), ...(s.link ? [s.link] : [])];
      for (let i = 0; i <= 24; i++) for (let j = 0; j <= 40; j++) {
        const x = i ? 20 + (right - 20) * (i - 1) / 23 : Math.min(next.x, right), y = j ? 10 + (low - 10) * (j - 1) / 39 : Math.min(next.y, low);
        let hidden = 0;
        for (const b of taken) {
          let area = 0;
          for (const p of parts) area += Math.max(0, Math.min(x + p.x + p.w + 6, b.x + b.w) - Math.max(x + p.x - 6, b.x)) * Math.max(0, Math.min(y + p.y + p.h + 6, b.y + b.h) - Math.max(y + p.y - 6, b.y));
          hidden += b.worth * Math.min(1, area / Math.max(1, b.w * b.h));
        }
        const cost = hidden * 2000 + Math.hypot(x - next.x, y - next.y) + 2 * Math.max(0, y + s.h + lift - H) + rank * 40;
        if (!best || cost < best.cost) best = {...s, x, y, hidden, cost};
      }
    });
    return {x: best.x, y: best.y, w: best.w, h: best.h, hidden: best.hidden, ask: best.ask, notes: make(best.spots), link: best.link, size, wide, hint};
  }

  return {setFont, layoutText, partBoxes, plainText, missing, penWidth, circle, strike, tick, underline, badge,
    make, at, pointAt, path, translate, scale, move, bounds, graphInk, sketchInk, SHAPES, DOODLES: Object.keys(DOODLES), sketchOf, doodleOf, looks, layoutSegment, layoutQuestion};
})();
if (typeof module !== 'undefined' && module.exports) module.exports = Ink;
