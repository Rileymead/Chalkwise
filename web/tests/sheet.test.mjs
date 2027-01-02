// Tests for the notes sheet to print (web/sheet.js). Run all web tests with: node --test web/tests/*.test.mjs
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync, readdirSync} from 'node:fs';
import {deflateSync, inflateSync} from 'node:zlib';

const require = createRequire(import.meta.url), Ink = require('../ink.js'), Sheet = require('../sheet.js');
const file = path => readFileSync(new URL(path, import.meta.url), 'utf8');
Ink.setFont(JSON.parse(file('../font.json')));
const folder = '../../Chalkwise/Content/Lessons/';
const lessons = readdirSync(new URL(folder, import.meta.url)).filter(f => f.startsWith('lesson-')).map(f => JSON.parse(file(folder + f)));
const picksOf = (lesson, look = 0) => lesson.segments.map((_, index) => ({index, look, take: 0}));
const latin = bytes => Buffer.from(bytes).toString('latin1');

test('every step has an explanation for the notes sheet', () => {
  // Setup
  const missing = [], strange = [];
  // Execute
  for (const {id, segments} of lessons) for (const s of segments) s.steps.forEach((step, i) => {
    const at = `${id}/${s.id} step ${i}`;
    if (!!step.recap !== (i > 0 || s.kind === 'rule')) missing.push(at);   // the problem itself needs none
    if ([...step.title + (step.recap || '')].some(ch => !Sheet.known(ch)) || step.recap?.length > 160) strange.push(at);
  });
  // Test
  assert.deepEqual(missing, []);
  assert.deepEqual(strange, [], 'only signs that can be printed, and not too long');
  // Teardown: nothing to clean up
});

test('two boards fit on every page, inside the margins and apart from each other', () => {
  // Setup
  const {PAPER, MARGIN} = Sheet, wrong = [];
  // Execute
  for (const lesson of lessons) for (const look of [0, 1, 2]) {
    const pages = Sheet.pages(lesson, picksOf(lesson, look), {topic: 'Algebra'});
    assert.equal(pages.length, 2);
    pages.forEach((page, p) => {
      const at = `${lesson.id} look ${look + 1} page ${p + 1}`, boxes = page.blocks.map(b => {
        const drawn = Ink.bounds(b.strokes), text = {top: Math.min(...b.texts.map(t => t.y - t.size)), bottom: Math.max(...b.texts.map(t => t.y))};
        if (text.top < drawn.y + drawn.h) wrong.push(at + ': text on the board');
        if (b.scale < 0.24) wrong.push(at + ': the board is too small to read');
        return {top: drawn.y, bottom: text.bottom};
      });
      const all = Ink.bounds(page.strokes), right = Math.max(...page.texts.map(t => t.x + Sheet.textWidth(t.text, t.size, t.bold)));
      if (all.x < MARGIN - 2 || all.y < MARGIN || all.x + all.w > PAPER.w - MARGIN + 2 || right > PAPER.w - MARGIN + 1 || boxes[1].bottom > PAPER.h - MARGIN) wrong.push(at + ': outside the margins');
      if (boxes[0].bottom > boxes[1].top) wrong.push(at + ': the boards touch');
    });
  }
  // Test
  assert.deepEqual(wrong, []);
  // Teardown: nothing to clean up
});

test('exponents, log bases and cube roots are printed small, not as gaps', async () => {
  // Setup
  const normal = Sheet.textWidth('2', 10), signs = [...'⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺ᐟⁿᵐˣʸᵗ₀₁₂₃₄₅₆₇₈₉ₐ∛°π∠△≈≅∥⊥'];
  // Execute
  const unknown = signs.filter(ch => ch !== '∛' && !Sheet.known(ch)), wide = [...'⁰⁴⁵⁶₂'].filter(ch => !(Sheet.textWidth(ch, 10) > 0 && Sheet.textWidth(ch, 10) < normal));
  const lines = Sheet.pages(lessons.find(l => l.id === 'exponents'), [0, 1, 2, 3].map(index => ({index, look: 0, take: 0}))).flatMap(p => p.texts).map(t => t.text).join(' ');
  // Test
  assert.deepEqual(unknown, []);
  assert.deepEqual(wide, []);
  assert.match(lines, /2⁻³/);
  assert.ok(!lines.includes('∛'));
  // Teardown: nothing to clean up
});

test('the sheet has the math but not the doodles', () => {
  // Setup
  const lesson = lessons.find(l => l.id === 'linear-equations'), board = Ink.layoutSegment(lesson.segments[0], {w: 1780, h: 1000, portrait: false, look: 0, take: 0});
  const count = list => list.reduce((n, t) => n + t.ink.strokes.length, 0);
  // Execute
  const [page] = Sheet.pages(lesson, [{index: 0, look: 0, take: 0}]);
  // Test
  assert.ok(count(board.doodles) > 0);
  assert.equal(page.blocks[0].strokes.length, count([board.title, ...board.items, ...board.sketches, ...board.badges, ...board.marks]));
  assert.equal(page.blocks.length, 1);
  // Teardown: nothing to clean up
});

test('the PDF is well formed and has no background', async () => {
  // Setup
  const lesson = lessons.find(l => l.id === 'inequalities');
  // Execute
  const text = latin(await Sheet.pdf(Sheet.pages(lesson, picksOf(lesson)), {title: 'Notes (1)', deflate: b => deflateSync(b)}));
  const starts = [...text.slice(text.lastIndexOf('\nxref')).matchAll(/^(\d{10}) 00000 n/gm)].map(m => +m[1]);
  const drawings = [...text.matchAll(/\/Length (\d+)\/Filter\/FlateDecode>>\nstream\n/g)].map(m => inflateSync(Buffer.from(text.substr(m.index + m[0].length, +m[1]), 'latin1')).toString('latin1'));
  // Test
  assert.ok(text.startsWith('%PDF-1.4') && text.endsWith('%%EOF\n'));
  assert.equal(+text.match(/startxref\n(\d+)/)[1], text.lastIndexOf('\nxref') + 1);
  starts.forEach((at, i) => assert.ok(text.startsWith(`${i + 1} 0 obj\n`, at), `object ${i + 1} is where the table says`));
  assert.ok(text.includes('/Title(Notes \\(1\\))'));
  assert.equal(drawings.length, 2);
  for (const d of drawings) {
    // Every line of a drawing is a stroke, a setting or text. Filled shapes (f, B), rectangles (re) and pictures (Do) don't occur.
    const other = d.split('\n').filter(l => !/ S$/.test(l) && !/^[\d. -]+ (RG|rg|w)$/.test(l) && !/^BT .* ET$/.test(l) && l !== '1 J 1 j');
    assert.deepEqual(other, []);
    assert.ok(!/NaN|undefined|Infinity/.test(d));
  }
  // Teardown: nothing to clean up
});

test('explanations break into lines between words, never inside a formula', () => {
  // Setup
  const text = 'Undo the + 3 first and then you will see that 2x + 3 − 3 = 11 − 3 is true';
  // Execute
  const lines = Sheet.wrap(text, 9, 120);
  // Test
  assert.equal(lines.join(' '), text);
  assert.ok(lines.length > 2 && lines.every(l => !/^[−+=]|[−+=]$/.test(l)), lines.join(' | '));
  assert.ok(lines.at(-1).includes(' '), 'no single word on the last line');
  // Teardown: nothing to clean up
});
