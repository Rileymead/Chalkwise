// Tests for what the tutor says: web/speech.js, web/voice.json and the recordings in web/audio/.
// Every test has four parts (SETT): Setup, Execute, Test, Teardown.
import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, readFileSync, readdirSync, statSync} from 'node:fs';
import Speech from '../speech.js';

const at = path => new URL(path, import.meta.url);
const LESSONS = '../../Chalkwise/Content/Lessons/';
const lessons = readdirSync(at(LESSONS)).filter(f => f.startsWith('lesson-')).sort().map(f => JSON.parse(readFileSync(at(LESSONS + f), 'utf8')));

test('maths is turned into words', () => {
  // Setup
  const cases = {'x² − 1': 'x squared minus 1', '2x + 3 = 11': '2 x plus 3 equals 11', '{2x}/{2}': '2 x over 2', '−4 · 3': 'negative 4 times 3',
    'x < 3': 'x is less than 3', 'x ≥ −2': 'x is greater than or equal to negative 2',
    'x = {−b ± √{b² − 4ac}}/{2a}': 'x equals negative b plus or minus the square root of b squared minus 4 a c over 2 a',
    '√8 = 2√2': 'the square root of 8 equals 2 times the square root of 2', 'f(g(2)) = f(5)': 'f of g of 2 equals f of 5', 'x + 3 = ±2': 'x plus 3 equals plus or minus 2',
    '2⁻³': '2 to the power of negative 3', 'x² · x⁵': 'x squared times x to the power of 5', 'xᵐ⁺ⁿ': 'x to the power of m plus n', '27²ᐟ³': '27 to the power of 2 over 3',
    '∛27 = 3': 'the cube root of 27 equals 3', 'log₂ 32 = 5': 'log base 2 of 32 equals 5', 'log₃(x − 6)': 'log base 3 of x minus 6',
    '{log 50}/{log 2}': 'log of 50 over log of 2', 'the log of 50': 'the log of 50', '(3i)²': '(3 i) squared',
    '∠A = 60°': 'angle A equals 60 degrees', '2πr': '2 pi r', 'πr² = 25π': 'pi r squared equals 25 pi', '△ABC ≅ △DEF': 'triangle A B C is congruent to triangle D E F', 'AB ∥ CD': 'A B is parallel to C D', '10π ≈ 31.4': '10 pi is about 31.4'};

  for (const [text, words] of Object.entries(cases)) {
    // Execute
    const said = Speech.spoken(text);

    // Test
    assert.equal(said, words);
  }

  // Teardown: nothing to clean up
});

test('no line has a symbol a voice could skip', () => {
  // Setup
  const symbols = /[−+=<>≤≥$×÷·²³^/{}√∛±°π∠△≈≅∥⊥()⁰¹⁴-⁹⁻⁺ᐟⁿᵐˣʸᵗ₀-₉ₐ]/;

  // Execute
  const lines = Speech.lines(lessons);

  // Test
  assert.ok(lines.length > 100);
  for (const line of lines) assert.doesNotMatch(line, symbols);

  // Teardown: nothing to clean up
});

test('every line is recorded by the man and the woman', () => {
  // Setup
  const lines = Speech.lines(lessons), voices = JSON.parse(readFileSync(at('../voice.json'), 'utf8'));

  for (const line of lines) {
    // Execute
    const entry = voices.lines[line];

    // Test
    assert.ok(entry, `not recorded yet, run web/tools/make_voice.py: "${line}"`);
    for (const who of ['man', 'woman']) {
      const words = line.split(/\s+/).length, bytes = statSync(at(`../audio/${who}/${entry.file}.mp3`)).size;
      assert.ok(entry[who] > words / 5 && entry[who] < words / 1.2 + 1.5, `${who} takes a believable time (${entry[who]} s): "${line}"`);
      assert.ok(bytes > entry[who] * 4000, 'the file holds that much sound');
    }
  }
  assert.equal(Object.keys(voices.lines).length, lines.length, 'no recordings are left over');

  // Teardown: nothing to clean up
});

test('the joined files hold exactly the recordings of each part', () => {
  // Setup
  const page = readFileSync(at('../index.html'), 'utf8');
  const {lines, packs} = JSON.parse(page.match(/id="voices">(.*?)<\/script>/s)[1]);

  for (const who of ['man', 'woman']) for (const lesson of lessons) lesson.segments.forEach((segment, i) => {
    // Execute
    const pack = packs[who][`${lesson.id}-${i}`], needed = Speech.lines([{segments: [segment]}]);
    assert.ok(existsSync(at('../' + pack.url)), 'not built yet, run python3 web/build.py');
    const joined = readFileSync(at('../' + pack.url));

    // Test
    for (const line of needed) {
      const {file} = lines[line], [from, to] = pack.at[file];
      assert.ok(joined.subarray(from, to).equals(readFileSync(at(`../audio/${who}/${file}.mp3`))), `${who}: "${line}"`);
    }
  });

  // Teardown: nothing to clean up
});

test('the online page stays far below 512 files, the most it may have', () => {
  // Setup
  const folders = ['man', 'woman'].map(who => at(`../packs/${who}/`));

  // Execute
  const files = 1 + folders.reduce((n, folder) => n + readdirSync(folder).length, 0);

  // Test
  assert.equal(files, 1 + 2 * lessons.reduce((n, l) => n + l.segments.length, 0), 'the page, and one file per part and voice');
  assert.ok(files < 450, `${files} files: time to join more of them (see pack() in web/build.py)`);

  // Teardown: nothing to clean up
});
