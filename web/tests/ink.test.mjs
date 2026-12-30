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
const BOARDS = [{w: 1600, h: 1000, portrait: false}, {w: 1000, h: 1500, portrait: true}];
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
  const texts = ['The rule', 'What do you think comes next?', 'coming soon', '0123456789−→×÷·²³₁₂'];
  for (const {segment} of segments) {
    texts.push(segment.title);
    for (const step of segment.steps) {
      texts.push(step.title || '', step.prompt || '');
      for (const b of step.beats) { if (b.write) texts.push(itemText(b.write)); if (b.mark?.part) texts.push(b.mark.part); }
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

test('there are 12 segments to lay out', () => {
  // Setup: the lessons are read at the top of the file
  // Execute
  const count = segments.length;

  // Test
  assert.equal(count, 12);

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
    assert.deepEqual(out.badges.map(b => b.step), segment.steps.map((_, i) => i).slice(1));

    // No two things overlap: title, items and step numbers.
    const boxes = [['title', out.title.box], ...out.items.map(i => [i.id, i.box]), ...out.badges.map(b => ['badge ' + b.step, b.box])];
    boxes.forEach(([n, a], i) => {
      assert.ok(inside(a, board), `${n} is on the board`);
      for (const [m, b] of boxes.slice(i + 1)) assert.ok(!overlap(a, b), `${n} overlaps ${m}`);
    });

    // All ink is on the board, and each item's ink is inside its own box (give or take a wobble).
    for (const {ink} of [out.title, ...out.items, ...out.badges, ...out.marks]) if (ink) assert.ok(inside(Ink.bounds(ink.strokes), board));
    for (const {ink, box, id, kind} of out.items) {
      if (kind === 'graph') continue;
      const b = Ink.bounds(ink.strokes);
      assert.ok(b.x >= box.x - 2 && b.y >= box.y - 2 && right(b) <= right(box) + 2 && bottom(b) <= bottom(box) + 2, `${id} stays in its box`);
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
