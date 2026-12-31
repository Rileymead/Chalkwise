// Checks the two choices of every "What do you think comes next?". Run with: node --test web/tests
// Every test has four parts: Setup, Execute, Test, Teardown.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {createRequire} from 'node:module';

const require = createRequire(import.meta.url);
const Ink = require('../ink.js'), Speech = require('../speech.js');
const readJSON = path => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const LESSONS = '../../Chalkwise/Content/Lessons/';
const lessons = readdirSync(new URL(LESSONS, import.meta.url)).filter(f => f.startsWith('lesson-')).map(f => readJSON(LESSONS + f));
Ink.setFont(readJSON('../font.json'));

const segments = lessons.flatMap(l => l.segments.map(segment => ({name: `${l.id}/${segment.id}`, segment})));
const questions = segments.flatMap(({name, segment}) => segment.steps.flatMap((step, s) => step.pauseBefore ? [{name: `${name} step ${s}`, segment, s, step, choice: step.choice}] : []));
// scale: how many screen pixels a board unit is
const BOARDS = [{w: 1780, h: 1000, portrait: false, scale: 0.6}, {w: 1780, h: 1000, portrait: false, scale: 0.24}, {w: 1780, h: 1000, portrait: false, scale: 0.2}, {w: 1000, h: 1500, portrait: true, scale: 0.33}, {w: 1000, h: 1500, portrait: true, scale: 0.28}];
const overlap = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
// The value of something like "(x − 4)(x + 3)" or "{2 − 5}/{4 − (−2)}" for a given x.
const value = (text, x) => Function('x', 'return ' + text.replace(/\{([^}]*)\}\/\{([^}]*)\}/g, '(($1)/($2))').replace(/−/g, '-').replace(/x²/g, '(x*x)').replace(/(\d)([x(])/g, '$1*$2').replace(/\)\(/g, ')*(').replace(/·/g, '*'))(x);

test('every question has two different choices and a reason', () => {
  // Setup
  const wrong = [];
  // Execute
  for (const {name, choice} of questions) {
    if (!choice) { wrong.push(`${name}: no choice`); continue; }
    for (const key of ['right', 'wrong', 'why']) if (!choice[key]?.trim()) wrong.push(`${name}: "${key}" is empty`);
    if (choice.right === choice.wrong) wrong.push(`${name}: both choices are the same`);
    for (const key of ['right', 'wrong']) for (const ch of Ink.missing(choice[key])) wrong.push(`${name}: "${ch}" can't be written`);
  }
  // Test
  assert.ok(questions.length >= 35);
  assert.deepEqual(wrong, []);
  // Teardown: nothing to clean up
});

test('a choice without a question before it is a mistake', () => {
  // Setup
  const steps = segments.flatMap(({name, segment}) => segment.steps.map((step, s) => ({name: `${name} step ${s}`, step})));
  // Execute
  const lost = steps.filter(({step}) => step.choice && !step.pauseBefore).map(({name}) => name);
  // Test
  assert.deepEqual(lost, [], 'these steps need "pauseBefore": true');
  // Teardown: nothing to clean up
});

test('the right factors and fractions are right, and the wrong ones are wrong', () => {
  // Setup: what each of these should be equal to
  const problems = {'factoring-quadratics/basic step 3': 'x² + 5x + 6', 'factoring-quadratics/negative step 3': 'x² − x − 12', 'slope/negative step 1': '−{1}/{2}'};
  // Execute
  const results = Object.entries(problems).map(([name, problem]) => {
    const {choice} = questions.find(q => q.name === name), same = text => [-2, 0, 1, 5].every(x => Math.abs(value(text, x) - value(problem, x)) < 1e-9);
    return {name, right: same(choice.right), wrong: same(choice.wrong)};
  });
  // Test
  for (const {name, right, wrong} of results) { assert.equal(right, true, `${name}: the right one`); assert.equal(wrong, false, `${name}: the wrong one`); }
  // Teardown: nothing to clean up
});

test('the notes fit on the board, stay apart, and never hide the lines of the step before', () => {
  // Setup
  const wrong = [];
  // Execute
  for (const {name, segment, s, step, choice} of questions) for (const board of BOARDS) for (const look of [0, 1, 2]) {
    const layout = Ink.layoutSegment(segment, {...board, look, take: 0}), where = `${name}, look ${look + 1}, ${board.w} at ${board.scale}`;
    const q = Ink.layoutQuestion(layout, {step: s, prompt: step.prompt || Speech.PROMPT, choice, ...board});
    const boxes = [{x: 0, y: 0, w: q.ask.w, h: q.ask.h}, ...q.notes, q.link].map(b => ({...b, x: b.x + q.x, y: b.y + q.y}));
    boxes.forEach((b, i) => {
      if (b.x < 0 || b.y < 0 || b.x + b.w > board.w || b.y + b.h > board.h) wrong.push(`${where}: note ${i} is off the board`);
      boxes.slice(0, i).forEach((a, j) => { if (overlap(a, b)) wrong.push(`${where}: notes ${j} and ${i} overlap`); });
    });
    for (const item of layout.items.filter(i => i.step === s - 1)) {
      const line = Ink.bounds(item.ink.strokes), hidden = boxes.reduce((sum, b) => sum + overlap(b, line), 0) / (line.w * line.h);
      if (hidden > 0.1) wrong.push(`${where}: hides ${Math.round(hidden * 100)}% of a line that is needed`);
    }
  }
  // Test
  assert.deepEqual(wrong, []);
  // Teardown: nothing to clean up
});

test('the reasons and the praise are recorded too', () => {
  // Setup
  const lines = new Set(Speech.lines(lessons)), recorded = readJSON('../voice.json').lines;
  // Execute
  const needed = [...questions.map(q => q.choice.why), ...Speech.PRAISE, Speech.SECOND_TRY].map(Speech.spoken);
  // Test
  for (const line of needed) assert.ok(lines.has(line) && recorded[line], `not recorded: "${line}"`);
  // Teardown: nothing to clean up
});
