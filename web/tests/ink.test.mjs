// Tests for web/ink.js. Run with:  node --test web/tests/
// Every test has four parts (SETT): Setup, Execute, Test, Teardown.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import vm from 'node:vm';
import Ink from '../ink.js';

const readJSON = path => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const LESSONS = '../../Chalkwise/Content/Lessons/';
const lessons = readdirSync(new URL(LESSONS, import.meta.url)).filter(f => f.startsWith('lesson-')).map(f => readJSON(LESSONS + f));
const curriculum = readJSON(LESSONS + 'curriculum.json');
const segments = lessons.flatMap(l => l.segments.map(s => ({name: `${l.id}/${s.id}`, segment: s})));
const LOOKS = [0, 1, 2];
const BOARDS = [{w: 1780, h: 1000, portrait: false}, {w: 1000, h: 1500, portrait: true}];
Ink.setFont(readJSON('../font.json'));

// The text of a written item, as it is drawn.
const itemText = w => w.graph ? '' : [w.label && w.label + ' = ', w.math ?? w.answer ?? w.text ?? w.rule ?? '→ ' + w.note].filter(Boolean).join('');
const markTarget = m => m.circle || m.strike || m.tick || m.underline;
const right = b => b.x + b.w, bottom = b => b.y + b.h;
const overlap = (a, b) => a.x < right(b) && b.x < right(a) && a.y < bottom(b) && b.y < bottom(a);
const inside = (box, board) => box.x >= 0 && box.y >= 0 && right(box) <= board.w && bottom(box) <= board.h;
const near = (a, b, tolerance = 1e-6) => Math.abs(a - b) <= tolerance;

// How far a point is from the nearest part of a stroke.
function distanceToStroke([x, y], {pts}) {
  let best = Infinity;
  for (let i = 0; i + 3 < pts.length; i += 2) {
    const dx = pts[i + 2] - pts[i], dy = pts[i + 3] - pts[i + 1], len2 = dx * dx + dy * dy;
    const t = len2 ? Math.min(1, Math.max(0, ((x - pts[i]) * dx + (y - pts[i + 1]) * dy) / len2)) : 0;
    best = Math.min(best, Math.hypot(x - pts[i] - t * dx, y - pts[i + 1] - t * dy));
  }
  return best;
}

test('every character shown on the board can be drawn', () => {
  // Setup
  const texts = ['The rule', 'What do you think comes next?', 'coming soon', '0123456789−→×÷·²³₁₂<>≤≥±√'];
  for (const {segment} of segments) {
    texts.push(segment.title);
    for (const step of segment.steps) {
      texts.push(step.title || '', step.prompt || '');
      for (const b of step.beats) { if (b.write) texts.push(itemText(b.write)); if (b.mark?.part) texts.push(b.mark.part); for (const look of LOOKS) for (const shape of Ink.sketchOf(b, look)?.shapes || []) if (shape.label) texts.push(shape.label); for (const d of [b.doodle || []].flat()) texts.push(d.text || ''); }
    }
  }
  for (const l of lessons) texts.push(l.title, l.summary || '');
  for (const c of curriculum.courses) { texts.push(c.title, c.tagline); for (const x of c.concepts) texts.push(x.title, x.blurb); }

  // Execute
  const missing = texts.flatMap(t => Ink.missing(t).map(ch => `${ch} in "${t}"`));

  // Test
  assert.ok(texts.length > 100, 'the lessons were really read');
  assert.deepEqual(missing, []);

  // Teardown: nothing to clean up
});

test('a root sign reaches over everything that is under it', () => {
  for (const [markup, plain, under] of [['√{b² − 4ac}', '√b² − 4ac', 'b² − 4ac'], ['2√49 + 1', '2√49 + 1', '49'], ['{6 ± √{36 − 28}}/{2}', '6 ± √36 − 28/2', '36 − 28']]) {
    // Setup
    const layout = Ink.layoutText(markup, {size: 60}), [inside] = Ink.partBoxes(layout, under), at = plain.indexOf('√');

    // Execute
    const [hook, bar] = layout.strokes.filter(s => s.at === at).map(s => Ink.bounds([s]));

    // Test
    assert.equal(layout.plain, plain);
    assert.equal(layout.boxes.length, plain.length);
    assert.ok(hook.x + hook.w <= inside.x + 1, 'the hook is left of it');
    assert.ok(bar.y + bar.h < inside.y, 'the bar is above it');
    assert.ok(bar.x <= inside.x && bar.x + bar.w >= inside.x + inside.w, 'the bar is as wide as what is under it');
    assert.ok(bar.x + bar.w < inside.x + inside.w + 12, 'and not much wider');
  }

  // Teardown: nothing to clean up
});

test('an unknown character is reported and leaves a gap', () => {
  // Setup
  const text = 'a☃b';

  // Execute
  const missing = Ink.missing(text), layout = Ink.layoutText(text, {size: 60}), without = Ink.layoutText('ab', {size: 60});

  // Test
  assert.deepEqual(missing, ['☃']);
  assert.equal(layout.boxes.length, 3);
  assert.equal(layout.strokes.length, without.strokes.length);
  assert.ok(layout.w > without.w);

  // Teardown: nothing to clean up
});

test('wrapped text stays within maxWidth', () => {
  // Setup
  const notes = segments.flatMap(({segment}) => segment.steps.flatMap(s => s.beats)).map(b => b.write).filter(w => w && (w.note || w.text || w.rule)).map(itemText);

  for (const text of notes) for (const maxWidth of [350, 500, 700]) {
    // Execute
    const layout = Ink.layoutText(text, {size: 42, maxWidth, hang: 40}), ink = Ink.bounds(layout.strokes);

    // Test
    assert.ok(layout.w <= maxWidth, `"${text}" is ${layout.w} wide, limit ${maxWidth}`);
    assert.ok(right(ink) <= maxWidth, `ink of "${text}" sticks out`);
    assert.equal(layout.plain, text.replace(/[{}]/g, ''), 'wrapping keeps the text');
    assert.equal(layout.boxes.length, layout.plain.length);
  }

  // Teardown: nothing to clean up
});

test('a line breaks at the wide gap, and not inside brackets', () => {
  // Setup
  const gap = 'm > 0: uphill      m < 0: downhill', brackets = 'a + b = (x + p)(x + q)';

  // Execute
  const one = Ink.layoutText(gap, {size: 46, maxWidth: 520}), two = Ink.layoutText(brackets, {size: 60, maxWidth: 480});

  // Test
  assert.equal(one.lines.length, 2);
  assert.ok(one.boxes[gap.lastIndexOf('m')].y > one.lines[0].baseline, 'the second m starts the second line');
  assert.equal(two.lines.length, 2);
  assert.ok(two.boxes[brackets.indexOf('=')].y > two.lines[0].baseline, 'the = starts the second line');

  // Teardown: nothing to clean up
});

test('a fraction is stacked: top, then bar, then bottom', () => {
  // Setup
  const markup = '−{2x}/{3} + 1';

  // Execute
  const layout = Ink.layoutText(markup, {size: 60});
  const [minus, two, x, bar, three] = layout.boxes, middle = b => b.y + b.h / 2;

  // Test
  assert.equal(layout.plain, '−2x/3 + 1');
  assert.equal(layout.boxes.length, layout.plain.length);
  assert.ok(bottom(two) < bar.y && bottom(x) < bar.y, 'top is above the bar');
  assert.ok(three.y > bottom(bar), 'bottom is below the bar');
  for (const b of [two, x, three]) assert.ok(b.x > bar.x && right(b) < right(bar), 'the bar covers the digits');
  assert.ok(near(middle(bar), middle(minus), 3), 'the bar is level with the minus sign');
  const ink = Ink.bounds(layout.strokes);
  assert.ok(ink.y >= 0 && bottom(ink) <= layout.h, 'the line grew to hold the fraction');

  // Teardown: nothing to clean up
});

test('a 1 has a flag, so 11 does not look like two bars', () => {
  // Setup
  const flagOf = layout => { const {pts} = layout.strokes[0], ys = pts.filter((_, i) => i % 2), top = ys.indexOf(Math.min(...ys)); return {top, dx: pts[top * 2] - pts[0], dy: pts[1] - ys[top], h: Math.max(...ys) - ys[top]}; };

  // Execute
  const one = Ink.layoutText('1', {size: 100}), eleven = Ink.layoutText('11', {size: 100}), seven = Ink.layoutText('7', {size: 100}), raised = Ink.layoutText('¹', {size: 100});
  const flag = flagOf(one), small = flagOf(raised);

  // Test
  assert.equal(one.strokes.length, 1, 'written without lifting the pen');
  assert.ok(flag.top > 0 && flag.dx > 0 && flag.dy > 0, 'the pen goes up to the right first, then down');
  assert.ok(flag.dy < flag.h * 0.35, 'the flag is short');
  assert.ok(small.top > 0 && small.dy > 0, 'a raised 1 has a flag too');
  assert.ok(one.boxes[0].w < seven.boxes[0].w * 0.6, 'much narrower than a 7');
  assert.ok(eleven.boxes[1].x > right(eleven.boxes[0]), 'two of them stay apart');

  // Teardown: nothing to clean up
});

test('text grows when there is room, and a step stays in one column', () => {
  // Setup
  const problem = count => ({id: 'p', title: 'Test', steps: Array.from({length: count}, () => ({beats: [{say: 'a', write: {math: '2x = 8'}}, {say: 'b', write: {math: 'x = 4'}}]}))});

  for (const board of BOARDS) {
    // Execute
    const short = Ink.layoutSegment(problem(2), board), long = Ink.layoutSegment(problem(board.portrait ? 9 : 8), board);

    // Test
    assert.ok(short.fits && long.fits);
    assert.ok(short.fs > 1.2, `a short problem is written bigger, scale ${short.fs}`);
    assert.ok(long.fs < short.fs, 'a long one is smaller');
    for (const {items} of [short, long]) for (let i = 0; i < items.length; i += 2) {
      assert.ok(near(items[i].box.x, items[i + 1].box.x) && items[i].box.y < items[i + 1].box.y, `step ${items[i].step} is in one column`);
    }
  }

  // Teardown: nothing to clean up
});

test('numbers on the axes keep clear of the line', () => {
  // Setup: this line crosses the y axis at 4, where there is also a number
  const graph = {xRange: [-4, 6], yRange: [-1, 7], points: [{x: -2, y: 5}, {x: 4, y: 2}], drawLine: true}, box = {x: 900, y: 150, w: 600, h: 500};

  // Execute
  const strokes = Ink.graphInk(graph, box, 'g'), line = strokes.find(s => s.color === 'ink');
  const numbers = strokes.filter(s => s.color === 'muted' && Ink.bounds([s]).h < 40 && s.pts.length > 6);

  // Test
  assert.ok(numbers.length >= 6);
  for (const n of numbers) for (let i = 0; i < n.pts.length; i += 2) assert.ok(distanceToStroke([n.pts[i], n.pts[i + 1]], line) > 5, 'no number touches the line');

  // Teardown: nothing to clean up
});

test('raised and lowered digits are small and in the right place', () => {
  // Setup
  const middle = b => b.y + b.h / 2;

  // Execute
  const [x, raised, y, lowered, two] = Ink.layoutText('x²y₂2', {size: 60}).boxes;

  // Test
  assert.ok(raised.h < two.h * 0.7 && lowered.h < two.h * 0.7);
  assert.ok(middle(raised) < x.y, 'the ² is above the x');
  assert.ok(middle(lowered) > middle(two), 'the ₂ is low');

  // Teardown: nothing to clean up
});

test('every sign in an exponent is small and raised, and a log base is small and low', () => {
  // Setup
  const middle = b => b.y + b.h / 2;

  // Execute
  const wrong = [...'⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺ᐟⁿᵐˣʸᵗ'].filter(sign => {
    const [base, raised] = Ink.layoutText('8' + sign, {size: 60}).boxes;
    return !(raised.h < base.h * 0.75 && middle(raised) < middle(base));
  });
  const [, , , low, , eight] = Ink.layoutText('log₂ 8', {size: 60}).boxes;

  // Test
  assert.deepEqual(wrong, []);
  assert.ok(low.h < eight.h * 0.7 && middle(low) > middle(eight));

  // Teardown: nothing to clean up
});

test('a cube root is a root sign with a small 3 that touches nothing', () => {
  // Setup
  const strokes = markup => { const l = Ink.layoutText(markup, {size: 60}); return {all: l.strokes.filter(s => s.at === 0), plain: l.plain}; };

  // Execute
  const square = strokes('√{27}'), cube = strokes('∛{27}');

  // Test
  assert.equal(cube.plain, '∛27');
  assert.equal(cube.all.length, square.all.length + 1, 'one stroke more: the 3');
  const boxes = cube.all.map(s => Ink.bounds([s])), three = boxes.reduce((a, b) => a.w * a.h < b.w * b.h && a.h > 5 ? a : b.h > 5 ? b : a);
  assert.ok(three.h < 25 && three.x < Math.min(...boxes.filter(b => b !== three && b.w > 25).map(b => b.x)), 'small, and left of the bar');

  // Teardown: nothing to clean up
});

test('every part a lesson marks is found in its target', () => {
  // Setup
  const cases = [];
  for (const {name, segment} of segments) {
    const beats = segment.steps.flatMap(s => s.beats);
    for (const {mark} of beats) if (mark?.part) cases.push({name, mark, target: beats.find(b => b.write?.id === markTarget(mark)).write});
  }

  for (const {name, mark, target} of cases) {
    // Execute
    const layout = Ink.layoutText(itemText(target), {size: 60}), boxes = Ink.partBoxes(layout, mark.part, mark.all);

    // Test
    const at = layout.plain.indexOf(mark.part);
    assert.ok(at >= 0, `${name}: "${mark.part}" is in "${layout.plain}"`);
    assert.equal(boxes.length, mark.all ? layout.plain.split(mark.part).length - 1 : 1);
    assert.ok(near(boxes[0].x, layout.boxes[at].x));
    assert.ok(boxes[0].w < layout.w);
  }
  assert.ok(cases.length >= 4);

  // Teardown: nothing to clean up
});

test('part boxes: repeats, fractions, and falling back to everything', () => {
  // Setup
  const groups = Ink.layoutText('2x(x + 3) + 1(x + 3)', {size: 60}), fraction = Ink.layoutText('m = −{1}/{2}', {size: 60});

  // Execute
  const all = Ink.partBoxes(groups, '(x + 3)', true), first = Ink.partBoxes(groups, '(x + 3)');
  const half = Ink.partBoxes(fraction, '{1}/{2}'), none = Ink.partBoxes(groups, 'zebra'), whole = Ink.partBoxes(groups);

  // Test
  assert.equal(all.length, 2);
  assert.ok(right(all[0]) < all[1].x);
  assert.deepEqual(first, [all[0]]);
  assert.equal(half.length, 1);
  assert.ok(half[0].x > fraction.boxes[4].x && half[0].h > fraction.boxes[5].h * 2);
  assert.deepEqual(none, [{x: 0, y: 0, w: groups.w, h: groups.h}]);
  assert.deepEqual(whole, none);

  // Teardown: nothing to clean up
});

test('marks go where they should', () => {
  // Setup
  const box = {x: 100, y: 200, w: 180, h: 50};

  // Execute
  const [circle] = Ink.circle(box, 's'), [strike] = Ink.strike(box, 's'), [tick] = Ink.tick(box, 's'), [under] = Ink.underline(box, 's');
  const badge = Ink.bounds(Ink.badge(12, 50, 60, 24));

  // Test
  const c = Ink.bounds([circle]), s = Ink.bounds([strike]), t = Ink.bounds([tick]), u = Ink.bounds([under]);
  assert.ok(c.x < box.x && c.y < box.y && right(c) > right(box) && bottom(c) > bottom(box), 'the circle goes around');
  assert.ok(s.x < box.x && right(s) > right(box) && s.y > box.y && bottom(s) < bottom(box), 'the strike goes through');
  assert.ok(t.x > right(box) && t.x < right(box) + 40, 'the tick is just to the right');
  assert.ok(u.y >= bottom(box) && u.y < bottom(box) + 12, 'the underline is just below');
  assert.ok(near(badge.x + badge.w / 2, 50, 4) && near(badge.y + badge.h / 2, 60, 4) && badge.w < 56);
  assert.deepEqual([circle.color, strike.color, tick.color, under.color], ['red', 'red', 'green', 'blue']);

  // Teardown: nothing to clean up
});

test('Ink.at: nothing at 0, everything at 1', () => {
  // Setup
  const ink = Ink.make(Ink.layoutText('{2x}/{2} = i', {size: 60}).strokes), last = ink.strokes.at(-1).pts, first = ink.strokes[0].pts;

  // Execute
  const start = Ink.at(ink, 0), end = Ink.at(ink, 1), empty = Ink.at(Ink.make([]), 0.5);

  // Test
  assert.deepEqual(start, {done: 0, partial: 0, pen: first.slice(0, 2), down: false});
  assert.deepEqual(end, {done: ink.strokes.length, partial: 0, pen: last.slice(-2), down: false});
  assert.deepEqual(empty, {done: 0, partial: 0, pen: null, down: false});

  // Teardown: nothing to clean up
});

test('the pen is on the stroke when down, only moves forward, and never jumps', () => {
  // Setup
  const ink = Ink.make(Ink.layoutText('y = −{2}/{3}x² ÷ i: 5', {size: 60}).strokes), steps = 3000;
  let before = Ink.at(ink, 0), ups = 0, downs = 0;

  for (let i = 1; i < steps; i++) {
    // Execute
    const now = Ink.at(ink, i / steps);

    // Test
    if (now.down) { downs++; assert.ok(distanceToStroke(now.pen, ink.strokes[now.done]) < 0.001); } else ups++;
    assert.ok(now.partial >= 0 && now.partial <= 1);
    assert.ok(now.done + now.partial >= before.done + before.partial, `went backwards at ${i / steps}`);
    // In the air the pen covers 1 / 0.3 times as much ground.
    assert.ok(Math.hypot(now.pen[0] - before.pen[0], now.pen[1] - before.pen[1]) <= ink.total / steps / 0.3 + 0.001);
    before = now;
  }
  assert.ok(ups > 0 && downs > ups);

  // Teardown: nothing to clean up
});

test('the same seed gives exactly the same writing', () => {
  // Setup
  const {segment} = segments[0], opts = {size: 60, seed: 'a'};

  // Execute
  const one = Ink.layoutText('2x + 3', opts), two = Ink.layoutText('2x + 3', opts), other = Ink.layoutText('2x + 3', {...opts, seed: 'b'});
  const boardOne = Ink.layoutSegment(segment, BOARDS[0]), boardTwo = Ink.layoutSegment(segment, BOARDS[0]);

  // Test
  assert.deepEqual(one, two);
  assert.notDeepEqual(one.strokes, other.strokes);
  assert.deepEqual(boardOne, boardTwo);

  // Teardown: nothing to clean up
});

test('ink.js also works as a plain browser script', () => {
  // Setup
  const page = vm.createContext({}), source = readFileSync(new URL('../ink.js', import.meta.url), 'utf8');

  // Execute
  vm.runInContext(source, page);   // no window, document or module in here

  // Test
  assert.equal(typeof page.Ink.layoutText, 'function');

  // Teardown: nothing to clean up
});

test('there are 60 segments to lay out', () => {
  // Setup: the lessons are read at the top of the file
  // Execute
  const count = segments.length;

  // Test
  assert.equal(count, 60);

  // Teardown: nothing to clean up
});

for (const board of BOARDS) for (const {name, segment} of segments) {
  test(`${name} fits the ${board.portrait ? 'tall' : 'wide'} board`, () => {
    // Setup
    const beats = segment.steps.flatMap((s, si) => s.beats.map((b, bi) => ({...b, id: `${segment.id}-${si}-${bi}`})));

    // Execute
    const out = Ink.layoutSegment(segment, board);

    // Test
    assert.ok(out.fits);
    assert.ok(out.fs >= 0.8, `text is still readable, scale ${out.fs}`);
    assert.deepEqual(out.items.map(i => i.id), beats.filter(b => b.write).map(b => b.id));
    assert.deepEqual(out.marks.map(m => m.id), beats.filter(b => b.mark).map(b => b.id + '-m'));
    assert.deepEqual(out.sketches.map(k => k.id), beats.filter(b => b.draw).map(b => b.id + '-d'));
    assert.deepEqual(out.badges.map(b => b.step), segment.steps.map((_, i) => i).slice(1));

    // No two things overlap: title, items, sketches and step numbers. (An `into` drawing shares its sketch's box.)
    const boxes = [['title', out.title.box], ...out.items.map(i => [i.id, i.box]), ...out.sketches.filter(k => !k.draw.into).map(k => [k.id, k.box]), ...out.badges.map(b => ['badge ' + b.step, b.box])];
    boxes.forEach(([n, a], i) => {
      assert.ok(inside(a, board), `${n} is on the board`);
      for (const [m, b] of boxes.slice(i + 1)) assert.ok(!overlap(a, b), `${n} overlaps ${m}`);
    });

    // All ink is on the board, and each item's ink is inside its own box (give or take a wobble).
    for (const {ink} of [out.title, ...out.items, ...out.sketches, ...out.badges, ...out.marks]) if (ink) assert.ok(inside(Ink.bounds(ink.strokes), board));
    for (const {ink, box, id, kind} of out.items) {
      if (kind === 'graph') continue;
      const b = Ink.bounds(ink.strokes);
      assert.ok(b.x >= box.x - 2 && b.y >= box.y - 2 && right(b) <= right(box) + 2 && bottom(b) <= bottom(box) + 2, `${id} stays in its box`);
    }
    for (const {ink, box, id} of out.sketches) {
      const b = Ink.bounds(ink.strokes);
      assert.ok(b.x >= box.x - 3 && b.y >= box.y - 3 && right(b) <= right(box) + 3 && bottom(b) <= bottom(box) + 3, `${id} stays in its box`);
    }

    // Teardown: nothing to clean up
  });
}

test('the graph is drawn inside its box, in a teacher\'s order', () => {
  // Setup
  const graph = {xRange: [-1, 5], yRange: [-1, 7], points: [{x: 1, y: 2}, {x: 3, y: 6}], drawLine: true, showRiseRun: true};
  const box = {x: 900, y: 150, w: 420, h: 540};

  // Execute
  const strokes = Ink.graphInk(graph, box, 'g'), again = Ink.graphInk(graph, box, 'g');

  // Test
  const b = Ink.bounds(strokes), colors = strokes.map(s => s.color);
  assert.ok(b.x >= box.x - 40 && b.y >= box.y - 40 && right(b) <= right(box) + 40 && bottom(b) <= bottom(box) + 40, 'ink stays near the box');
  assert.deepEqual(strokes, again, 'same seed, same graph');
  assert.equal(colors[0], 'muted', 'axes come first');
  assert.ok(colors.indexOf('blue') < colors.indexOf('ink') && colors.indexOf('ink') < colors.indexOf('red'), 'points, then the line, then rise and run');
  assert.ok(Ink.graphInk({...graph, showRiseRun: false}, box, 'g').every(s => s.color !== 'red'), 'no rise and run unless asked');

  // Teardown: nothing to clean up
});

test('every graph in the lessons gets ink on both boards', () => {
  // Setup
  const withGraph = segments.filter(({segment}) => segment.steps.some(s => s.beats.some(b => b.write?.graph)));

  // Execute
  const results = withGraph.flatMap(({name, segment}) => BOARDS.map(board => ({name, board, layout: Ink.layoutSegment(segment, board)})));

  // Test
  assert.ok(withGraph.length >= 3);
  for (const {name, board, layout} of results) {
    for (const item of layout.items.filter(i => i.kind === 'graph')) {
      assert.ok(item.ink.strokes.length > 10, name);
      assert.ok(inside(Ink.bounds(item.ink.strokes), board), `${name}: graph ink is on the board`);
    }
  }

  // Teardown: nothing to clean up
});

/* ---------- Sketches ---------- */
const COLOR_NAMES = ['ink', 'blue', 'red', 'green', 'muted'];
const OPTIONS = ['color', 'dashed', 'hatch', 'closed', 'both', 'at', 'size'];

// The corners of the area a shape covers: [left, top, right, bottom].
function extent(shape) {
  const around = ([x, y, rx, ry = rx]) => [x - rx, y - ry, x + rx, y + ry];
  if (shape.rect) { const [x, y, w, h] = shape.rect; return [x, y, x + w, y + h]; }
  if (shape.circle || shape.ellipse) return around(shape.circle || shape.ellipse);
  if (shape.arc) {   // only the part that is drawn: its two ends, and the points at the top, bottom, left and right if it passes them
    const [x, y, r, from, to] = shape.arc, at = [from, to, ...Array.from({length: 17}, (_, i) => i * 90 - 720).filter(a => a > Math.min(from, to) && a < Math.max(from, to))].map(a => a * Math.PI / 180);
    const xs = at.map(a => x + r * Math.cos(a)), ys = at.map(a => y - r * Math.sin(a));
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  }
  const v = shape.label ? shape.at : shape.line || shape.arrow || shape.poly || shape.curve;
  const xs = v.filter((_, i) => i % 2 === 0), ys = v.filter((_, i) => i % 2);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

test('every sketch in the lessons is written correctly', () => {
  // Setup
  const counts = {line: [4], rect: [4], circle: [3], ellipse: [4], arc: [5]};   // the others take any number of points
  let sketches = 0;

  for (const {name: part, segment} of segments) for (const look of LOOKS) {
    const name = `${part} look ${look + 1}`, sizes = {};   // the sketches so far, by id
    for (const beat of segment.steps.flatMap(s => s.beats)) {
      const draw = Ink.sketchOf(beat, look);
      if (!draw) continue;
      sketches++;

      // Execute
      const size = draw.into ? sizes[draw.into] : draw.size;

      // Test
      assert.deepEqual(Object.keys(draw).filter(k => !['id', 'into', 'size', 'alt', 'shapes'].includes(k)), [], name);
      assert.ok(size, `${name}: ${draw.into ? `"${draw.into}" is an earlier sketch` : 'a new sketch has a size'}`);
      assert.ok(!(draw.into && (draw.size || draw.id)), `${name}: an "into" drawing uses the size and id of its sketch`);
      assert.ok(draw.alt?.trim().length > 10, `${name}: has a description`);
      assert.ok(draw.shapes.length > 0);
      if (draw.id) { assert.ok(!sizes[draw.id], `${name}: id "${draw.id}" is used once`); sizes[draw.id] = size; }
      for (const shape of draw.shapes) {
        const where = `${name}: ${JSON.stringify(shape)}`, kinds = Object.keys(shape).filter(k => !OPTIONS.includes(k)), [kind] = kinds;
        assert.ok(kinds.length === 1 && Ink.SHAPES.includes(kind), `${where} is one known shape`);
        assert.ok(!shape.color || COLOR_NAMES.includes(shape.color), `${where} has a known colour`);
        assert.ok(!shape.hatch || ['rect', 'circle', 'ellipse'].includes(kind) || shape.closed, `${where} can be hatched`);
        const numbers = kind === 'label' ? shape.at : shape[kind];
        assert.ok(numbers.every(Number.isFinite), where);
        assert.ok(kind === 'label' ? numbers.length === 2 : counts[kind] ? counts[kind].includes(numbers.length) : numbers.length >= 4 && numbers.length % 2 === 0, `${where} has the right number of numbers`);
        const [x0, y0, x1, y1] = extent(shape);
        assert.ok(x0 >= 0 && y0 >= 0 && x1 <= size[0] && y1 <= size[1], `${where} is inside ${size}`);
      }
    }
  }
  assert.ok(sketches >= 20, 'the sketches were really read');

  // Teardown: nothing to clean up
});

test('every shape can be drawn, inside its box and the same way each time', () => {
  // Setup
  const box = {x: 500, y: 300, w: 200, h: 200};
  const examples = {line: [20, 20, 180, 150], arrow: [20, 180, 100, 60, 180, 100], rect: [20, 20, 160, 100], circle: [100, 100, 60], ellipse: [100, 100, 80, 40],
    arc: [100, 100, 80, 0, 90], poly: [20, 180, 100, 20, 180, 180], curve: [20, 100, 60, 40, 120, 160, 180, 100], label: '{1}/{2}'};

  for (const kind of Ink.SHAPES) {
    const draw = {size: [200, 200], shapes: [{[kind]: examples[kind], at: [100, 100], color: 'blue'}]};

    // Execute
    const one = Ink.sketchInk(draw, box, 'a'), two = Ink.sketchInk(draw, box, 'a'), other = Ink.sketchInk(draw, box, 'b');
    const half = Ink.sketchInk(draw, {...box, w: 100, h: 100}, 'a');

    // Test
    const b = Ink.bounds(one), small = Ink.bounds(half);
    assert.ok(one.length && one.every(s => s.color === 'blue' && s.pts.every(Number.isFinite)), kind);
    assert.ok(b.x >= box.x && b.y >= box.y && right(b) <= right(box) && bottom(b) <= bottom(box), `${kind} is in its box`);
    assert.ok(near(small.w, b.w / 2, 6) && near(small.h, b.h / 2, 6), `${kind} scales with its box`);
    assert.deepEqual(one, two);
    if (kind !== 'arc' && kind !== 'curve') assert.notDeepEqual(one, other, `${kind} has a wobble`);
  }

  // Teardown: nothing to clean up
});

test('an arc goes counterclockwise from the right, and an arrow points at its end', () => {
  // Setup
  const box = {x: 0, y: 0, w: 200, h: 200}, draw = shape => Ink.sketchInk({size: [200, 200], shapes: [shape]}, box, 's');

  // Execute
  const [arc] = draw({arc: [100, 100, 50, 0, 90]}), arrow = draw({arrow: [20, 100, 180, 100]}), both = draw({arrow: [20, 100, 180, 100], both: true});

  // Test
  assert.ok(near(arc.pts[0], 150) && near(arc.pts[1], 100), 'starts on the right');
  assert.ok(near(arc.pts.at(-2), 100) && near(arc.pts.at(-1), 50), 'ends at the top');
  assert.equal(arrow.length, 2);
  assert.deepEqual(arrow[1].pts.slice(2, 4), [180, 100], 'the head touches the end');
  assert.ok(arrow[1].pts[0] < 180 && arrow[1].pts[4] < 180, 'and opens backwards');
  assert.deepEqual(both[2].pts.slice(2, 4), [20, 100]);
  assert.ok(both[2].pts[0] > 20 && both[2].pts[4] > 20);

  // Teardown: nothing to clean up
});

test('dashes and hatching', () => {
  // Setup
  const box = {x: 0, y: 0, w: 200, h: 200}, draw = shape => Ink.sketchInk({size: [200, 200], shapes: [shape]}, box, 's');

  // Execute
  const dashed = draw({line: [10, 100, 190, 100], dashed: true}), plain = draw({rect: [40, 60, 120, 80]});
  const [outline, ...lines] = draw({rect: [40, 60, 120, 80], hatch: true});

  // Test
  assert.ok(dashed.length >= 5);
  for (let i = 1; i < dashed.length; i++) assert.ok(dashed[i].pts[0] > dashed[i - 1].pts.at(-2) + 5, 'there is a gap between dashes');
  assert.deepEqual([outline], plain, 'the outline does not change');
  assert.ok(lines.length >= 6);
  const b = Ink.bounds(lines);
  assert.ok(b.x >= 40 && b.y >= 60 && right(b) <= 160 && bottom(b) <= 140, 'hatching stays inside the outline');

  // Teardown: nothing to clean up
});

test('an "into" drawing lands in the box of its sketch', () => {
  // Setup
  const segment = {id: 's', title: 'Test', steps: [{beats: [
    {say: 'a', write: {math: 'x = 1'}, draw: {id: 'pic', size: [400, 200], alt: 'A line.', shapes: [{line: [10, 10, 390, 190]}]}},
    {say: 'b', draw: {into: 'pic', alt: 'A dot.', shapes: [{circle: [200, 100, 10]}]}},
  ]}, {beats: [{say: 'c', draw: {size: [100, 100], alt: 'A box.', shapes: [{rect: [10, 10, 80, 80]}]}}]}]};

  for (const board of BOARDS) {
    // Execute
    const {sketches, badges} = Ink.layoutSegment(segment, board), [first, more, last] = sketches, dot = Ink.bounds(more.ink.strokes);

    // Test
    assert.deepEqual(sketches.map(k => k.id), ['s-0-0-d', 's-0-1-d', 's-1-0-d']);
    assert.deepEqual(more.box, first.box);
    assert.ok(near(dot.x + dot.w / 2, first.box.x + first.box.w / 2, 2) && near(dot.y + dot.h / 2, first.box.y + first.box.h / 2, 2));
    assert.ok(last.first && badges.length === 1, 'a step that only draws still gets its number');
    assert.ok(!overlap(first.box, last.box));
  }

  // Teardown: nothing to clean up
});

/* ---------- Looks, handwriting and doodles ---------- */
test('every part has three looks, and each look has its own pictures', () => {
  for (const {name, segment} of segments) {
    // Setup
    const beats = segment.steps.flatMap(s => s.beats);

    // Execute
    const pictures = LOOKS.map(look => beats.map(b => Ink.sketchOf(b, look)).filter(Boolean).map(d => d.alt).join());

    // Test
    assert.equal(Ink.looks(segment), LOOKS.length, name);
    assert.equal(new Set(pictures).size, LOOKS.length, `${name}: no look repeats another`);
  }

  // Teardown: nothing to clean up
});

test('every look fits both boards however it is written, and nothing overlaps', () => {
  for (const {name, segment} of segments) for (const board of BOARDS) for (const look of LOOKS) for (let take = 0; take < 6; take++) {
    // Setup
    const where = `${name} look ${look + 1} take ${take} ${board.portrait ? 'tall' : 'wide'}`;

    // Execute
    const out = Ink.layoutSegment(segment, {...board, look, take});

    // Test
    assert.ok(out.fits && out.fs >= (board.portrait ? 0.7 : 0.85), `${where} is big enough to read (${out.fs.toFixed(2)})`);
    const boxes = [out.title.box, ...out.items.map(i => i.box), ...out.sketches.filter(k => !k.draw.into).map(k => k.box), ...out.badges.map(b => b.box)];
    boxes.forEach((a, i) => boxes.slice(i + 1).forEach(b => assert.ok(!overlap(a, b), `${where}: overlap`)));
    const pictures = out.sketches.filter(k => !k.draw.into).map(k => k.box);
    for (const d of out.doodles) {
      assert.ok(inside(d.box, board), `${where}: ${d.id} is on the board`);
      if (!['rays', 'wave'].includes(d.kind)) for (const b of pictures) assert.ok(d.target === out.sketches.find(k => k.box === b)?.id || !overlap(d.box, b), `${where}: ${d.id} is clear of the sketches`);
    }
    const planned = segment.steps.flatMap(s => s.beats).filter(b => Ink.doodleOf(b, look)).length;
    if (!board.portrait) assert.ok(out.doodles.length >= Math.ceil(planned / 2), `${where}: most doodles find room`);
  }

  // Teardown: nothing to clean up
});

test('margin notes keep away from other writing on the same row', () => {
  // Setup
  const near = 45, crowded = []; let count = 0;
  // Execute
  for (const {name, segment} of segments) for (const board of BOARDS) for (const look of [0, 1, 2]) {
    const out = Ink.layoutSegment(segment, {...board, look, take: 0});
    for (const note of out.doodles.filter(d => d.kind === 'note')) {
      count++;
      const b = Ink.bounds(note.ink.strokes.slice(0, -2));   // without its arrow
      const others = [...out.items.filter(i => i.layout && i.id !== note.target).flatMap(i => i.layout.boxes.filter(c => c.w)), ...out.badges.map(c => c.box)];
      if (others.some(o => o.y < b.y + b.h && o.y + o.h > b.y && o.x < b.x + b.w + near && o.x + o.w > b.x - near)) crowded.push(`${name} look ${look + 1}: ${note.id}`);
    }
  }
  // Test: on a full board one may have no better place
  assert.ok(count > 100 && crowded.length <= 1, crowded.join(', '));
  // Teardown: nothing to clean up
});

test('doodles are written correctly', () => {
  // Setup
  const ends = {};

  for (const {name, segment} of segments) for (const look of LOOKS) {
    const beats = segment.steps.flatMap(s => s.beats), ids = beats.flatMap(b => [b.write?.id, Ink.sketchOf(b, look)?.id]).filter(Boolean);
    let count = 0;
    beats.forEach((beat, n) => {
      // Execute
      const doodle = Ink.doodleOf(beat, look);
      if (!doodle) return;
      count++;
      const kinds = Object.keys(doodle).filter(k => !['text', 'part', 'color'].includes(k)), target = beats.findIndex(b => b.write?.id === doodle[kinds[0]] || Ink.sketchOf(b, look)?.id === doodle[kinds[0]]);

      // Test
      assert.ok(kinds.length === 1 && Ink.DOODLES.includes(kinds[0]), `${name}: ${JSON.stringify(doodle)} is one known doodle`);
      assert.ok(ids.includes(doodle[kinds[0]]) && target <= n, `${name}: ${JSON.stringify(doodle)} belongs to something already on the board`);
      assert.equal(kinds[0] === 'note', !!doodle.text, `${name}: only notes have a text`);
      if (doodle.part) assert.ok(Ink.plainText(itemText(beats[target].write)).includes(Ink.plainText(doodle.part)), `${name}: "${doodle.part}" is in its target`);
    });
    assert.ok(count >= 1, `${name} look ${look + 1} has a doodle`);
  }

  // Teardown: nothing to clean up
});

test('no two letters are alike, but the same take is always the same', () => {
  // Setup
  const segment = segments[0].segment, shape = b => [b.w.toFixed(1), b.h.toFixed(1)].join('x');

  // Execute
  const boxes = Ink.layoutText('xxxxxxxxxxxx', {size: 60}).boxes;
  const [a, again, other] = [1, 1, 2].map(take => JSON.stringify(Ink.layoutSegment(segment, {...BOARDS[0], take}).items[0].ink.strokes));

  // Test
  assert.ok(new Set(boxes.map(shape)).size >= 11, 'twelve times x, nearly all different');
  assert.equal(a, again);
  assert.notEqual(a, other, 'a replay is written once more');

  // Teardown: nothing to clean up
});
