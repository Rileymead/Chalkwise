// Checks that the pen writes things when the voice says them. Run with: node --test web/tests
// Every test has four parts: Setup, Execute, Test, Teardown.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {createRequire} from 'node:module';

const require = createRequire(import.meta.url);
const Ink = require('../ink.js'), Timing = require('../timing.js'), {spoken} = require('../speech.js');
const readJSON = path => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const LESSONS = '../../Chalkwise/Content/Lessons/';
const lessons = readdirSync(new URL(LESSONS, import.meta.url)).filter(f => f.startsWith('lesson-')).map(f => readJSON(LESSONS + f));
const recorded = readJSON('../voice.json').lines;
Ink.setFont(readJSON('../font.json'));

const PEN = 950, drawKey = look => 'draw' + (look ? look + 1 : '');   // PEN: PEN_SPEED in template.html

// Every sentence of every lesson, with everything the pen does during it, for each set of sketches.
const beats = lessons.flatMap(lesson => lesson.segments.flatMap(segment => [0, 1, 2].flatMap(look => {
  const board = Ink.layoutSegment(segment, {w: 1780, h: 1000, portrait: false, look, take: 0});
  return segment.steps.flatMap((step, s) => step.beats.map((beat, b) => {
    const id = `${segment.id}-${s}-${b}`, when = beat.when || {}, get = (list, end) => list.find(x => x.id === id + end);
    const found = {write: get(board.items, ''), [drawKey(look)]: get(board.sketches, '-d'), mark: get(board.marks, '-m'), doodle: get(board.doodles, '-k')};
    const parts = Object.entries(found).filter(([, t]) => t).map(([key, t]) => ({id: key, ink: t.ink, cue: when[key], plain: t.layout?.plain,
      before: t.first ? board.badges.find(x => x.step === s)?.ink.total : 0, late: key === 'doodle' || t.kind === 'tick'}));
    return {name: `${lesson.id}/${id} look ${look + 1}`, look, beat, when, parts, say: beat.say, speech: beat.speech || spoken(beat.say)};
  }));
})));
const clockFor = (speech, who) => Timing.clock(speech, recorded[speech][who], recorded[speech].pauses[who]);
const planFor = ({parts, say, speech}, who) => Timing.plan(parts, clockFor(speech, who), {say, speech, spoken, seconds: recorded[speech][who], pen: PEN});

test('every "when" names words of its sentence, and a part that is really written', () => {
  // Setup
  const wrong = [];
  // Execute
  for (const {name, when, parts, say} of beats) {
    for (const [key, cue] of Object.entries(when)) {
      if (!/^(write|draw[23]?|mark|doodle)$/.test(key)) wrong.push(`${name}: unknown "${key}"`);
      if (typeof cue === 'string') { if (Timing.find(say, cue) < 0) wrong.push(`${name}: "${cue}" is not in the sentence`); continue; }
      const part = parts.find(p => p.id === key);
      let place = 0, char = 0;
      for (const [piece, words] of cue) {
        place = Timing.find(say, words, place);
        if (place < 0) { wrong.push(`${name}: "${words}" is not in the sentence, or not after the one before it`); break; }
        if (!part) continue;                                   // another set of sketches
        if (part.plain != null) { char = part.plain.indexOf(piece, char); if (char++ < 0) wrong.push(`${name}: "${piece}" is not written, or not after the one before it`); }
        else if (!part.ink.strokes.some(k => k.at === piece)) wrong.push(`${name}: ${key} has no part ${piece}`);
      }
    }
    for (const key of Object.keys(when)) if (!key.startsWith('draw') && !parts.some(p => p.id === key)) wrong.push(`${name}: a time for "${key}", but there is none`);
  }
  // Test
  assert.deepEqual([...new Set(wrong)], []);
  // Teardown: nothing to clean up
});

test('nothing is written before its words, if the sentence is long enough', () => {
  // Setup
  const early = [];
  let checked = 0;
  // Execute
  for (const beat of beats) for (const who of ['man', 'woman']) {
    const clock = clockFor(beat.speech, who), plan = planFor(beat, who), whole = recorded[beat.speech][who];
    for (const part of beat.parts) {
      const pieces = Timing.cut(part.ink, part.cue, beat.say, part.plain), planned = plan[part.id].slice(part.before ? 1 : 0);
      pieces.forEach(({place}, i) => {
        if (place == null) return;
        // The pen may only start sooner when it would not be done in time otherwise.
        const said = clock.at(Timing.heard(beat.say, place, beat.speech, spoken)), start = planned[i].t0;
        const later = Object.values(plan).flat().filter(x => x.t0 >= start).reduce((sum, x) => sum + x.t1 - x.t0, 0);
        checked++;
        if (start < said - 0.01 && start + later < whole - 0.2) early.push(`${beat.name} ${who} ${part.id} ${i}: ${start.toFixed(1)} s, said at ${said.toFixed(1)} s`);
      });
    }
  }
  // Test
  assert.deepEqual(early, []);
  assert.ok(checked > 400, `only ${checked} pieces have words`);
  // Teardown: nothing to clean up
});

test('the pen does one thing at a time and is done when the sentence ends', () => {
  // Setup
  const wrong = [];
  // Execute
  for (const beat of beats) for (const who of ['man', 'woman']) {
    const plan = planFor(beat, who), whole = recorded[beat.speech][who], all = Object.values(plan).flat().sort((a, b) => a.t0 - b.t0);
    all.forEach((x, i) => { if (i && x.t0 < all[i - 1].t1 - 1e-6) wrong.push(`${beat.name} ${who}: two things at once`); });
    if (all.length && all.at(-1).t1 > whole) wrong.push(`${beat.name} ${who}: not done in time`);
    for (const {id} of beat.parts) {
      let last = 0;
      for (let t = 0; t <= whole; t += 0.1) { const p = Timing.progress(plan[id], t); if (p < last) wrong.push(`${beat.name} ${who} ${id}: goes back`); last = p; }
      if (Timing.progress(plan[id], 0) !== 0 || Math.abs(Timing.progress(plan[id], whole) - 1) > 1e-9) wrong.push(`${beat.name} ${who} ${id}: not from 0 to 1`);
    }
  }
  // Test
  assert.deepEqual([...new Set(wrong)], []);
  // Teardown: nothing to clean up
});

test('the clock follows the pauses of the recording', () => {
  // Setup: a line of 6 seconds with a long pause after "One."
  const text = 'One. Two three', clock = Timing.clock(text, 6, [[3, 1, 4]]);
  // Execute
  const two = clock.at(text.indexOf('Two')), during = clock.char(2.5), end = clock.at(text.length);
  // Test
  assert.equal(two, 4);
  assert.equal(during, 3, 'still at the full stop');
  assert.ok(end > 5.5 && end <= 6);
  // Teardown: nothing to clean up
});

test('the pauses in voice.json are punctuation marks, in order, inside the recording', () => {
  // Setup
  const wrong = [];
  // Execute
  for (const [line, info] of Object.entries(recorded)) for (const who of ['man', 'woman']) {
    let char = -1, time = 0;
    for (const [at, from, to] of info.pauses[who]) {
      if (!/[,.;:?!]/.test(line[at] || '') || at <= char || from < time || to <= from || to > info[who]) wrong.push(`${who}: ${line} ${at}`);
      char = at; time = to;
    }
  }
  // Test
  assert.deepEqual(wrong, []);
  // Teardown: nothing to clean up
});

test('a place in the subtitle is found in what the voice reads', () => {
  // Setup: the voice reads "x²" as two words
  const say = 'You get x² plus 5x. Done.', speech = spoken(say);
  // Execute
  const at = Timing.heard(say, say.indexOf('Done'), speech, spoken);
  // Test
  assert.equal(speech.slice(at), 'Done.');
  // Teardown: nothing to clean up
});

test('every stroke knows which character, shape or part of a graph it belongs to', () => {
  // Setup
  const line = Ink.layoutText('a {12}/{3} b', {size: 60}), plain = line.plain;
  // Execute
  const has = new Set(line.strokes.map(s => plain[s.at]));
  // Test
  assert.equal(plain.replace(/\s+/g, ' '), 'a 12/3 b');
  assert.deepEqual([...has].sort(), ['/', '1', '2', '3', 'a', 'b']);
  for (const {parts} of beats) for (const p of parts) if (p.id.startsWith('draw')) assert.ok(p.ink.strokes.every(s => Number.isInteger(s.at)));
  // Teardown: nothing to clean up
});

test('a pen that stops between two strokes leaves no dot', () => {
  // Setup
  const ink = Ink.make(Ink.layoutText('2x = 8', {size: 60}).strokes);
  // Execute
  const stops = ink.ends.slice(0, -1).map(end => Ink.at(ink, end / ink.total * (1 + 1e-15)));
  // Test
  stops.forEach((stop, i) => { assert.equal(stop.done, i + 1); assert.equal(stop.partial, 0); });
  // Teardown: nothing to clean up
});
