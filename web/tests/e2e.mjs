// Browser test for the built page. Run with:  node web/tests/e2e.mjs [folder for screenshots]
// It plays every part of every lesson in a real (headless) browser and checks what
// a person would see. Each check has four parts (SETT): Setup, Execute, Test, Teardown.
// It needs Playwright, and web/index.html built by web/build.py.
// The checks don't depend on each other. To split them over several runs:  --part 1/3, --part 2/3, --part 3/3
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {mkdirSync, readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const require = createRequire(import.meta.url), {chromium} = require('playwright');
const Ink = require('../ink.js');

const PAGE = new URL('../index.html', import.meta.url).href;
const args = process.argv.slice(2), partAt = args.indexOf('--part');
const [PART, PARTS] = partAt < 0 ? [1, 1] : args.splice(partAt, 2)[1].split('/').map(Number);
const SHOTS = args[0], AT_ONCE = 2;   // pages open at the same time in this run
if (SHOTS) mkdirSync(SHOTS, {recursive: true});
const ALGEBRA = ['linear-equations', 'slope', 'factoring-quadratics', 'inequalities', 'systems'], ALGEBRA_2 = ['functions', 'quadratic-formula', 'complex-numbers', 'exponents', 'logarithms'],
  GEOMETRY = ['angles', 'congruent-triangles', 'similar-triangles', 'pythagorean-theorem', 'circles'];
const LESSONS = [...ALGEBRA, ...ALGEBRA_2, ...GEOMETRY];
const WIDE = {width: 1440, height: 900}, TALL = {width: 1024, height: 1366};
let failed = 0;

// Opens the page muted and fast, and collects anything the page complains about.
async function open(browser, {viewport = WIDE, colorScheme = 'light', reducedMotion = 'no-preference', hash = '', muted = true, speed = 2, plays = {}, base = PAGE, think = false} = {}) {
  const context = await browser.newContext({viewport, colorScheme, reducedMotion});
  const page = await context.newPage();
  page.errors = [];
  page.on('pageerror', e => page.errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') page.errors.push(m.text()); });
  await page.addInitScript(saved => { for (const [k, v] of Object.entries(saved)) localStorage.getItem('chalkwise.' + k) ?? localStorage.setItem('chalkwise.' + k, JSON.stringify(v)); }, {speed, muted, plays});
  // Most checks don't wait the 2 seconds before the choices appear. think: true keeps them.
  if (!think) await page.addInitScript(() => { const later = window.setTimeout; window.setTimeout = (fn, ms, ...more) => later(fn, ms === 2000 ? 30 : ms, ...more); });
  await page.goto(base + (hash ? '#' + hash : ''));
  await page.waitForTimeout(1500);
  return page;
}

// What is on the board right now.
const board = page => page.evaluate(() => {
  const paths = [...document.querySelectorAll('#strokes path')], surface = document.getElementById('surface').getBoundingClientRect();
  const out = p => { const r = p.getBoundingClientRect(); return r.left < surface.left - 2 || r.top < surface.top - 2 || r.right > surface.right + 2 || r.bottom > surface.bottom + 2; };
  return {
    total: paths.length,
    hidden: paths.filter(p => p.getAttribute('visibility') === 'hidden').length,
    partial: paths.filter(p => p.getAttribute('visibility') === 'visible' && p.hasAttribute('stroke-dasharray')).length,
    offBoard: paths.filter(p => p.getAttribute('visibility') === 'visible' && out(p)).length,
    dark: document.body.classList.contains('dark'),
  };
});

// How far the pen tip is from the end of the stroke being drawn, in board units (null if none is being drawn).
const penGap = page => page.evaluate(() => {
  const pen = document.getElementById('pen'), path = [...document.querySelectorAll('#strokes path[stroke-dasharray]')].find(p => p.getAttribute('visibility') === 'visible');
  if (!path || pen.classList.contains('off') || pen.classList.contains('up')) return null;
  const end = path.getPointAtLength(parseFloat(path.getAttribute('stroke-dasharray')) * path.getTotalLength());
  const [, x, y] = pen.style.transform.match(/translate\(([-\d.]+)px,\s*([-\d.]+)px\)/).map(Number);
  return Math.hypot(end.x - x, end.y - y);
});

// Plays the open part to its end, tapping through every "what comes next?" pause.
async function playToEnd(page, during = async () => {}) {
  if (await page.$('#go')) await page.click('#go');
  for (let i = 0; i < 400; i++) {
    await page.waitForTimeout(250);
    await during(i);
    if (await page.$('.ask.open:not(.picked)')) await page.click('#show').catch(() => {});   // it may just be gone
    if (await page.$('#toConcepts')) return;
  }
  throw new Error('the part never finished');
}

// At double speed the pen may end a moment after the voice, but not more than 2 seconds.
const penDone = page => page.waitForFunction(() => [...document.querySelectorAll('#strokes path')].every(p => p.getAttribute('visibility') === 'visible' && !p.hasAttribute('stroke-dasharray')), null, {timeout: 2000}).catch(() => {});

const jobs = [];
const check = (name, body) => jobs.push({name, body});

const browser = await chromium.launch();

// Every part of every lesson in every look, on both board shapes and in both themes.
LESSONS.forEach((lesson, l) => { for (let part = 0; part < 4; part++) for (let look = 0; look < 3; look++) {
  const tall = (l + part + look) % 2 === 1, label = tall ? 'tall dark' : 'wide light';
  check(`${lesson}, part ${part + 1}, look ${look + 1} finishes fully drawn (${label})`, async () => {
    // Setup: as if this part was already played `look` times
    const names = JSON.parse(readFileSync(new URL(`../../Chalkwise/Content/Lessons/lesson-${lesson}.json`, import.meta.url))).segments.map(s => s.id);
    const page = await open(browser, {...(tall ? {viewport: TALL, colorScheme: 'dark'} : {}), hash: lesson, plays: {[`${lesson}/${names[part]}`]: look}});
    let worstGap = 0, samples = 0;

    // Execute
    if (part) { await page.click(`#tabs [data-seg="${part}"]`); await page.waitForTimeout(2600); }
    await playToEnd(page, async () => { const gap = await penGap(page); if (gap != null) { samples++; worstGap = Math.max(worstGap, gap); } });
    await penDone(page);
    const seen = await board(page);
    if (SHOTS) await page.screenshot({path: `${SHOTS}/${lesson}-${part + 1}-look${look + 1}-${label.replace(' ', '-')}.png`});

    // Test
    assert.ok(seen.total > 20, 'something is written');
    assert.equal(seen.hidden + seen.partial, 0, 'every stroke is finished');
    assert.equal(seen.offBoard, 0, 'nothing is off the board');
    assert.equal(seen.dark, tall, 'right theme');
    assert.ok(samples > 3, 'the pen was seen writing');
    assert.ok(worstGap < 3, `the pen tip stays on the stroke (worst gap ${worstGap.toFixed(1)})`);
    assert.deepEqual(page.errors, [], 'no errors on the page');

    // Teardown
    await page.context().close();
  });
} });

// A small web server for the folder web/, so the page loads its recordings like it does online.
async function serve() {
  const types = {html: 'text/html', mp3: 'audio/mpeg'}, root = new URL('../', import.meta.url);
  const server = createServer((q, r) => {
    try { const path = q.url.split(/[?#]/)[0].slice(1) || 'index.html', body = readFileSync(new URL(path, root)); r.writeHead(200, {'content-type': types[path.split('.').pop()] || 'text/plain', 'content-length': body.length}); r.end(body); }
    catch { r.writeHead(404); r.end(); }
  });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  return {server, base: `http://127.0.0.1:${server.address().port}/index.html`};
}
// Keep an eye on the page's sound: window.heard lists what was played, window.sound is the player.
const listen = page => page.evaluate(() => {
  const play = HTMLMediaElement.prototype.play; window.heard = [];
  HTMLMediaElement.prototype.play = function () { window.sound = this; if (!this.src.startsWith('data:')) window.heard.push(this.src); return play.call(this); };
});
const sound = page => page.evaluate(() => ({at: window.sound.currentTime, of: window.sound.duration, rate: window.sound.playbackRate, paused: window.sound.paused, heard: window.heard.length}));

check('the recorded voices play, and change speed and speaker in the middle of a line', async () => {
  // Setup
  const {server, base} = await serve(), page = await open(browser, {base, muted: false, speed: 1, hash: 'linear-equations'});
  await listen(page);

  // Execute
  await page.click('#go');
  await page.waitForTimeout(1500);
  const talking = await sound(page);
  await page.locator('#speed').fill('2');
  const from = await sound(page); await page.waitForTimeout(1000); const fast = await sound(page);
  await page.click('[data-who="woman"]');
  await page.waitForTimeout(500);
  const woman = await sound(page);
  await page.click('#pp');
  const stopped = await sound(page); await page.waitForTimeout(400); const still = await sound(page);
  await page.click('#pp');
  await playToEnd(page);
  const end = await sound(page), seen = await board(page);
  const asked = await page.evaluate(() => performance.getEntriesByType('resource').map(r => r.name));   // also what was loaded before the tap

  // Test
  assert.ok(talking.at > 0.7 && !talking.paused && talking.rate === 1, `the man talks (${JSON.stringify(talking)})`);
  assert.equal(fast.rate, 2);
  assert.ok(fast.at - from.at > 1.5, `twice as fast at once (${(fast.at - from.at).toFixed(2)} s in 1 s)`);
  assert.ok(woman.at / woman.of > fast.at / fast.of, 'the woman carries on where the man was');
  assert.ok(asked.some(u => u.includes('/packs/woman/')) && asked.some(u => u.includes('/packs/man/')));
  assert.ok(stopped.paused && still.at === stopped.at, 'pause stops the voice');
  assert.ok(end.heard >= 12, `every line was played (${end.heard})`);
  assert.equal(seen.hidden + seen.partial, 0);
  assert.deepEqual(page.errors, []);

  // Teardown
  await page.context().close(); server.close();
});

check('a phone call or unplugged headphones pause the lesson', async () => {
  // Setup
  const {server, base} = await serve(), page = await open(browser, {base, muted: false, speed: 1, hash: 'linear-equations'});
  const button = () => page.getAttribute('#pp', 'aria-label');
  await listen(page);
  await page.click('#go');
  await page.waitForTimeout(1500);
  const before = await button();

  // Execute: the phone itself stops the sound, and later starts it again
  await page.evaluate(() => window.sound.pause());
  await page.waitForTimeout(300);
  const stopped = await sound(page), waiting = await button();
  await page.waitForTimeout(6000);
  const later = await sound(page);
  await page.evaluate(() => window.sound.play());
  await page.waitForTimeout(800);
  const again = await sound(page), after = await button();
  await page.evaluate(() => window.sound.pause());
  await page.waitForTimeout(300);
  await page.click('#pp');
  await page.waitForTimeout(500);
  const tapped = await sound(page);
  await page.click('#mute');
  await page.evaluate(() => window.sound.play().catch(() => {}));
  await page.waitForTimeout(300);
  const muted = await sound(page);

  // Test
  assert.notEqual(waiting, before, 'the button offers to go on');
  assert.deepEqual([later.at, later.heard], [stopped.at, stopped.heard], 'the lesson waits, and no other voice takes over');
  assert.ok(again.at > stopped.at + 0.4 && after === before, 'it goes on with the sound');
  assert.ok(!tapped.paused && tapped.at > again.at, 'the button goes on from the same place');
  assert.ok(muted.paused, 'no old line is repeated while the voice is off');
  assert.deepEqual(page.errors, []);

  // Teardown
  await page.context().close(); server.close();
});

check('on a slow connection the lesson waits for its voice, and asks for one file per part', async () => {
  // Setup
  const {server, base} = await serve(), page = await open(browser, {base, muted: false, speed: 1}), asked = [];
  page.on('request', r => { if (/\.mp3/.test(r.url())) asked.push(new URL(r.url()).pathname); });
  await page.route('**/packs/**', async route => { await new Promise(done => setTimeout(done, 5000)); await route.continue(); });
  await page.evaluate(() => { window.device = 0; const say = speechSynthesis.speak.bind(speechSynthesis); speechSynthesis.speak = u => { if (u.text) window.device++; say(u); }; });
  await listen(page);
  await page.evaluate(() => { window.played = []; const play = HTMLMediaElement.prototype.play; HTMLMediaElement.prototype.play = function () { window.played.push(this.src.slice(0, 5)); return play.call(this); }; });

  // Execute
  await page.evaluate(() => { location.hash = 'functions'; });
  await page.waitForSelector('#go');
  const ahead = asked.length, atTap = await page.evaluate(() => { document.getElementById('go').click(); return window.played; });
  await page.waitForTimeout(1500);
  const early = await page.evaluate(() => window.heard.length);
  await page.waitForFunction(() => window.heard.length > 0, null, {timeout: 9000});
  await page.waitForTimeout(1000);
  const talking = await sound(page), device = await page.evaluate(() => window.device);

  // Test
  assert.equal(ahead, 1, 'the voice is on its way before the tap');
  assert.deepEqual(atTap, ['data:'], 'the tap itself plays a moment of silence, so the phone allows the voice later');
  assert.equal(early, 0, 'nothing is said before the voice is here');
  assert.ok(talking.at > 0.4 && !talking.paused, `then the recording plays (${JSON.stringify(talking)})`);
  assert.equal(device, 0, 'the device voice did not take over');
  assert.equal(asked.length, 1, `one file for the whole part (${asked.join()})`);
  assert.match(asked[0], /^\/packs\/man\/functions-0-/);
  assert.deepEqual(page.errors, []);

  // Teardown
  await page.context().close(); server.close();
});

check('without the joined files the single recordings still play', async () => {
  // Setup
  const {server, base} = await serve(), page = await open(browser, {base, muted: false, speed: 1}), asked = [];
  page.on('request', r => asked.push(r.url()));
  await page.route('**/packs/**', route => route.abort());
  await listen(page);

  // Execute
  await page.evaluate(() => { location.hash = 'slope'; });
  await page.waitForSelector('#go');
  await page.click('#go');
  await page.waitForTimeout(2500);
  const talking = await sound(page);

  // Test
  assert.ok(talking.at > 0.4 && !talking.paused, `the man talks (${JSON.stringify(talking)})`);
  assert.ok(asked.some(u => u.includes('/audio/man/')), 'from his single files');

  // Teardown
  await page.context().close(); server.close();
});

check('without the recordings the lesson still plays', async () => {
  // Setup
  const {server, base} = await serve(), page = await open(browser, {base, muted: false, hash: 'slope'});
  await page.route(/\/(audio|packs)\//, route => route.abort());

  // Execute
  await playToEnd(page);
  await penDone(page);
  const seen = await board(page);

  // Test
  assert.equal(seen.hidden, 0);
  assert.deepEqual(page.errors.filter(e => !/ERR_FAILED|Failed to load/.test(e)), []);

  // Teardown
  await page.context().close(); server.close();
});

check('at the end of a part, the page offers what is still open', async () => {
  // Setup
  const page = await open(browser, {hash: 'slope'}), offers = [];
  const finish = async () => {
    await playToEnd(page);
    offers.push(await page.evaluate(() => [document.querySelector('.msg .sr').textContent, ...[...document.querySelectorAll('.opts .main')].map(b => b.textContent.replace(' →', ''))]));
  };

  // Execute: start with the last problem, and do the first one last
  for (const part of [3, 2, 1]) { await page.click(`#tabs [data-seg="${part}"]`); await page.waitForTimeout(1200); await finish(); }
  await page.click('.opts .main'); await page.waitForTimeout(1200); await finish();
  await page.click('#tabs [data-seg="3"]'); await page.waitForTimeout(1200); await finish();

  // Test
  assert.deepEqual(offers, [
    ['Great job on a harder one!', 'Try Harder 1'],
    ["Nice work! There's a bit more in this lesson.", 'Try the first problem', 'Show me the rule'],
    ["Nice work! There's a bit more in this lesson.", 'Try the first problem'],
    ["Nice work! Now let's name the rule behind it.", 'Show me the rule'],
    ["You've done every problem in this lesson. Well done!"],
  ]);
  assert.deepEqual(page.errors, []);

  // Teardown
  await page.context().close();
});

check('replaying a part shows its next look', async () => {
  // Setup
  const page = await open(browser, {hash: 'linear-equations'}), drawings = () => page.evaluate(() => [...document.querySelectorAll('#words p')].map(p => p.textContent).filter(t => t.startsWith('Drawing')).join());

  // Execute
  const first = await drawings();
  await playToEnd(page);
  await page.click('#capL [data-seg="0"]');
  await page.waitForTimeout(1500);
  const second = await drawings();
  await page.click('#theme');
  await page.waitForTimeout(1500);
  const switched = await drawings();

  // Test
  assert.ok(first && second && first !== second, 'other sketches');
  assert.equal(switched, second, 'switching the theme keeps the sketches');
  assert.deepEqual(page.errors, []);

  // Teardown
  await page.context().close();
});

check('the page needs no network at all, also for its fonts', async () => {
  // Setup
  const page = await open(browser), requests = [];
  page.on('request', r => { if (!/^(file|data|blob):/.test(r.url())) requests.push(r.url()); });
  await page.reload();

  // Execute
  await page.waitForTimeout(2500);
  const menu = await board(page);
  await page.evaluate(() => { location.hash = 'slope'; });
  await page.waitForTimeout(1500);
  await playToEnd(page);
  await penDone(page);
  const lesson = await board(page), fonts = await page.evaluate(() => [...document.fonts].filter(f => f.status === 'loaded').map(f => f.family.replaceAll('"', '')).sort());

  // Test
  assert.ok(menu.total > 100 && menu.hidden === 0, 'the menu is written');
  assert.deepEqual(fonts, ['Nunito', 'Patrick Hand'], 'both fonts come with the page');
  assert.equal(lesson.hidden + lesson.partial, 0, 'the lesson is fully drawn');
  assert.deepEqual(requests, [], 'nothing is fetched');
  assert.deepEqual(page.errors, []);

  // Teardown
  await page.context().close();
});

check('the theme button, replay and step dots work in the middle of a sketch', async () => {
  // Setup: stop the first problem while its balance scale is being drawn
  const page = await open(browser, {hash: 'linear-equations'});
  await page.click('#go');
  await page.waitForFunction(() => document.querySelectorAll('#words p:not([hidden])').length >= 2, null, {timeout: 60000});
  await page.waitForTimeout(600);
  const before = await board(page);

  // Execute
  await page.click('#theme');
  await page.waitForTimeout(1300);
  const switched = await board(page);
  await page.click('#replay');
  await page.waitForTimeout(800);
  await page.click('#dots [data-step="2"]');
  await page.waitForTimeout(800);
  await playToEnd(page);
  await page.waitForTimeout(700);
  const end = await board(page);

  // Test
  assert.equal(before.dark, false);
  assert.equal(switched.dark, true, 'the board turned dark');
  assert.equal(switched.total, before.total, 'the same writing is back after the wipe');
  assert.ok(switched.total - switched.hidden >= before.total - before.hidden, 'nothing already written was lost');
  assert.equal(end.hidden + end.partial, 0, 'it still plays to a fully drawn end');
  assert.deepEqual(page.errors, []);

  // Teardown
  await page.context().close();
});

// The bar below the board and the board itself stay where they are, however long the sentence is.
for (const [width, height] of [[1440, 780], [1366, 650], [1024, 768], [390, 844], [390, 700], [844, 390], [750, 323]]) check(`the controls stay still while the tutor talks (${width}x${height})`, async () => {
  // Setup: this part has the longest sentences
  const page = await open(browser, {viewport: {width, height}, hash: 'linear-equations'});
  await page.click('#tabs [data-seg="1"]');
  await page.waitForSelector('#sub');
  await page.waitForTimeout(400);

  // Execute: note every place they are in, on every frame until the part ends
  await page.evaluate(() => {
    window.places = new Set(); window.unseen = 0;
    const at = id => { const r = document.getElementById(id).getBoundingClientRect(); return [r.x, r.y, r.width].map(Math.round).join(); };
    (function look() {
      const sub = document.getElementById('sub');
      if (!sub) return;
      places.add(['pp', 'speed', 'surface'].map(at).join(' | '));
      const em = sub.querySelector('em'), box = sub.getBoundingClientRect(), next = em?.getClientRects()[0];
      if (next && (next.top < box.top - 3 || next.bottom > box.bottom + 3)) unseen++;
      requestAnimationFrame(look);
    })();
  });
  await playToEnd(page);
  const {places, unseen} = await page.evaluate(() => ({places: [...window.places], unseen: window.unseen}));

  // Test
  assert.equal(places.length, 1, 'nothing moves: ' + places.slice(0, 4).join('  ->  '));
  assert.equal(unseen, 0, 'the words being said are always visible');
  assert.deepEqual(page.errors, []);

  // Teardown
  await page.context().close();
});

check('with reduced motion, writing appears at once and the lesson still plays', async () => {
  // Setup
  const page = await open(browser, {reducedMotion: 'reduce'});

  // Execute
  const menu = await board(page);
  await page.evaluate(() => { location.hash = 'factoring-quadratics'; });
  await page.waitForTimeout(1000);
  await playToEnd(page);
  await page.waitForTimeout(300);
  const end = await board(page);

  // Test
  assert.equal(menu.hidden + menu.partial, 0, 'the menu is complete straight away');
  assert.equal(end.hidden + end.partial, 0);
  assert.deepEqual(page.errors, []);

  // Teardown
  await page.context().close();
});

check('earlier steps are dimmed while a new one is written, and a wipe leaves a faint trace', async () => {
  // Setup
  const page = await open(browser, {hash: 'linear-equations'});
  const look = () => page.evaluate(() => ({dim: document.querySelectorAll('#strokes g.dim').length, ghosts: document.querySelectorAll('#ghost path').length, resting: document.getElementById('pen').classList.contains('rest')}));

  // Execute
  await page.click('#go');
  await page.waitForFunction(() => document.getElementById('pen').classList.contains('rest'), null, {timeout: 15000});
  const first = await look();
  await page.waitForSelector('.open #show', {timeout: 60000});
  await page.click('#show');
  await page.waitForTimeout(500);
  const second = await look();
  await playToEnd(page);
  const end = await look();
  await page.click('#tabs [data-seg="1"]');
  await page.waitForTimeout(1300);
  const next = await look();

  // Test
  assert.equal(first.dim, 0, 'nothing is dimmed during the question');
  assert.ok(first.resting, 'the pen waits on the board until the voice is done');
  assert.ok(second.dim > 0, 'the question is dimmed during step 1');
  assert.equal(end.dim, 0, 'everything is bright at the end');
  assert.ok(next.ghosts > 20, 'the wiped problem is still faintly there');
  assert.deepEqual(page.errors, []);

  // Teardown
  await page.context().close();
});

check('on an upright phone the tip is above the board, and the buttons are off the bottom edge', async () => {
  for (const [width, height, lifted] of [[390, 844, 24], [390, 700, 50], [375, 620, 24]]) {
    // Setup
    const page = await open(browser, {viewport: {width, height}, hash: 'systems'});

    // Execute
    const at = await page.evaluate(() => Object.fromEntries(['tabs', 'turn', 'surface', 'capL', 'capR'].map(id => { const r = document.getElementById(id).getBoundingClientRect(); return [id, {top: r.top, bottom: r.bottom}]; })));

    // Test
    const order = ['tabs', 'turn', 'surface', 'capL', 'capR'];
    order.slice(1).forEach((id, i) => assert.ok(at[id].top >= at[order[i]].bottom, `${id} is below ${order[i]} (${width}x${height})`));
    assert.ok(at.surface.top - at.turn.bottom < 20, 'the tip is right above the board');
    assert.ok(height - at.capR.bottom >= lifted, `room below the buttons: ${Math.round(height - at.capR.bottom)} px (${width}x${height})`);

    // Teardown
    await page.context().close();
  }
});

// A clock the test moves by hand: window.advance(ms) runs the timers and draws one frame. A whole part takes a second.
const fakeClock = () => {
  let now = 1000, id = 1;
  const timers = new Map(), frames = new Map(), add = (f, ms = 0, every, more) => { timers.set(id, {at: now + ms, every, run: () => f(...more)}); return id++; };
  performance.now = () => now;
  window.setTimeout = (f, ms, ...more) => add(f, ms, 0, more); window.setInterval = (f, ms, ...more) => add(f, ms, ms, more);
  window.clearTimeout = window.clearInterval = i => timers.delete(i);
  window.requestAnimationFrame = f => { frames.set(id, f); return id++; }; window.cancelAnimationFrame = i => frames.delete(i);
  window.advance = ms => {
    now += ms;
    for (const [i, t] of [...timers].filter(([, t]) => t.at <= now).sort((a, b) => a[1].at - b[1].at)) if (timers.has(i)) { if (t.every) t.at += t.every; else timers.delete(i); t.run(); }
    const run = [...frames.values()]; frames.clear(); run.forEach(f => f(now));
  };
};
// Plays to the end of the part, with frames of 5 to 245 ms like on a busy phone. Returns the frames in which the pen was
// not at the end of the line it was writing.
const playStuttering = page => page.evaluate(() => {
  const $ = s => document.querySelector(s), lost = [];
  for (let i = 0, seed = 7; i < 30000 && !$('#toConcepts'); i++) {
    advance(5 + (seed = seed * 16807 % 2147483647) % 240);
    if ($('.ask.open:not(.picked)')) $('#show').click();
    const pen = $('#pen'), lines = [...document.querySelectorAll('#strokes path[stroke-dasharray]')].filter(p => p.getAttribute('visibility') === 'visible');
    if (!lines.length || pen.classList.contains('off') || pen.classList.contains('up')) continue;
    const [, x, y] = pen.style.transform.match(/translate\(([-\d.]+)px,\s*([-\d.]+)px\)/).map(Number);
    for (const p of lines) { const end = p.getPointAtLength(parseFloat(p.getAttribute('stroke-dasharray')) * p.getTotalLength()), gap = Math.hypot(end.x - x, end.y - y); if (gap > 3) lost.push(`${gap.toFixed(0)} away at "${$('#sub')?.textContent.slice(0, 50)}"`); }
  }
  for (let i = 0; i < 150; i++) advance(16);
  return {lost, finished: !!$('#toConcepts')};
});

for (const lesson of LESSONS) check(`the pen never leaves a line unfinished on a busy phone (${lesson})`, async () => {
  const {segments} = JSON.parse(readFileSync(new URL(`../../Chalkwise/Content/Lessons/lesson-${lesson}.json`, import.meta.url)));
  for (const [part, {id}] of segments.entries()) for (const look of [0, 1, 2]) {
    // Setup
    const page = await (await browser.newContext({viewport: {width: 750, height: 323}})).newPage(), errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(fakeClock);
    await page.addInitScript(([key, look]) => { localStorage.setItem('chalkwise.muted', 'true'); localStorage.setItem('chalkwise.speed', '2'); localStorage.setItem('chalkwise.plays', JSON.stringify({[key]: look})); }, [`${lesson}/${id}`, look]);
    await page.goto('file://' + new URL('../index.html', import.meta.url).pathname + '#' + lesson);

    // Execute
    await page.evaluate(part => { for (let i = 0; i < 100; i++) advance(16); document.querySelector(part ? `#tabs [data-seg="${part}"]` : '#go').click(); }, part);
    const {lost, finished} = await playStuttering(page), seen = await board(page);

    // Test
    assert.ok(finished, `${id} ends`);
    assert.deepEqual(lost.slice(0, 3), [], `${id}, look ${look + 1}: the pen is where the line ends`);
    assert.equal(seen.hidden + seen.partial, 0, `${id}: everything is written`);
    assert.deepEqual(errors, []);

    // Teardown
    await page.context().close();
  }
});

check('every control fits, on every size of screen', async () => {
  for (const [width, height] of [[360, 560], [375, 553], [375, 667], [390, 664], [402, 780], [430, 932], [480, 320], [568, 260], [640, 300], [667, 331], [750, 323], [932, 430], [768, 1024], [1024, 600], [1280, 620], [1440, 900]]) {
    // Setup
    const page = await (await browser.newContext({viewport: {width, height}})).newPage(), errors = [], at = `${width}x${height}`;
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(fakeClock);
    await page.addInitScript(() => localStorage.setItem('chalkwise.muted', 'true'));
    await page.goto('file://' + new URL('../index.html', import.meta.url).pathname + '#inequalities');
    const settle = async () => { for (let i = 0; i < 3; i++) { await page.waitForTimeout(30); await page.evaluate(() => { for (let j = 0; j < 60; j++) advance(16); }); } };
    const wrong = () => page.evaluate(() => {
      const box = e => e.getBoundingClientRect(), seen = e => box(e).width && getComputedStyle(e).visibility !== 'hidden', out = [];
      const overlap = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2;
      const all = [...document.querySelectorAll('#surface,#back,#theme,#tabs,.turn,#capR>*,.opts button')].filter(seen), name = e => e.id || e.className || e.textContent;
      for (const [i, e] of all.entries()) {
        const b = box(e);
        if (b.left < -1 || b.top < -1 || b.right > innerWidth + 1 || b.bottom > innerHeight + 1) out.push(name(e) + ' is off the screen');
        for (const other of all.slice(0, i)) if (overlap(b, box(other))) out.push(name(e) + ' is on ' + name(other));
      }
      const slider = document.querySelector('#speed');
      if (seen(slider) && box(slider).width < 76) out.push('the speed slider is too short');
      return out;
    });

    // Execute
    await settle();
    const start = await wrong();
    await page.evaluate(() => { document.querySelector('#go').click(); for (let i = 0; i < 3000 && !document.querySelector('.ask.open'); i++) advance(16); });
    await settle();
    const question = await wrong();
    await page.evaluate(() => document.querySelector('#tabs [data-seg="1"]').click());
    const {finished} = await playStuttering(page);
    await settle();
    const end = await wrong();

    // Test
    assert.ok(finished, at);
    assert.deepEqual({start, question, end}, {start: [], question: [], end: []}, at);
    assert.deepEqual(errors, [], at);

    // Teardown
    await page.context().close();
  }
});

check('the notes sheet saves the boards you pick as a PDF', async () => {
  for (const artifact of [false, true]) {
    // Setup: finish the rule. In an artifact the page saves through window.claude, elsewhere as a normal download
    const page = await (await browser.newContext({viewport: {width: 750, height: 323}, acceptDownloads: true})).newPage(), errors = [], files = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.exposeFunction('keep', (name, start, size) => { files.push({name, start, size}); if (files.length === 2) throw new Error('no'); });
    await page.addInitScript(fakeClock);
    await page.addInitScript(artifact => {
      localStorage.setItem('chalkwise.muted', 'true');
      if (artifact) window.claude = {use: async name => name === 'downloads' ? {save: async ({filename, data}) => { try { await keep(filename, String.fromCharCode(...data.slice(0, 5)), data.length); } catch { throw {code: 'declined'}; } return {status: 'saved'}; }} : null};
    }, artifact);
    await page.goto('file://' + new URL('../index.html', import.meta.url).pathname + '#linear-equations');
    await page.evaluate(() => { for (let i = 0; i < 60; i++) advance(16); document.querySelector('#tabs [data-seg="1"]').click(); });
    await playStuttering(page);
    const tick = async () => { for (let i = 0; i < 6; i++) { await page.evaluate(() => advance(50)); await page.waitForTimeout(50); } };
    const save = async () => {
      if (artifact) { await page.click('#sheetSave'); return tick(); }
      const [file] = await Promise.all([page.waitForEvent('download'), page.click('#sheetSave')]), data = readFileSync(await file.path());
      files.push({name: file.suggestedFilename(), start: data.toString('latin1', 0, 5), size: data.length});
    };

    // Execute
    await page.click('#notes'); await tick();
    const picked = await page.$$eval('#sheetList input', all => all.map(b => b.checked));
    await save();
    const said = await page.textContent('#sheetMsg');
    await page.check('#sheetList input >> nth=0'); await page.check('#sheetList input >> nth=2'); await tick();
    const pages = await page.textContent('#sheetMsg');
    await save();
    const second = await page.textContent('#sheetMsg');
    for (const i of [0, 1, 2]) await page.uncheck(`#sheetList input >> nth=${i}`);
    await tick();
    const none = await page.isDisabled('#sheetSave');
    await page.keyboard.press('t');
    await page.keyboard.press('Escape');
    const open = await page.evaluate(() => document.querySelector('#sheet').open), dark = await page.evaluate(() => document.body.classList.contains('dark'));

    // Test
    assert.deepEqual(picked, [false, true, false, false], 'the finished part is picked');
    assert.deepEqual(files.map(f => [f.name, f.start]), Array(2).fill(['Chalkwise notes - Linear equations.pdf', '%PDF-']));
    assert.ok(files[1].size > files[0].size * 2, 'three boards are more than one');
    assert.match(said, /^Done/); assert.match(pages, /^2 pages/);
    if (artifact) assert.equal(second, 'Not saved.', 'saying no is fine');
    assert.ok(none, 'nothing picked: nothing to save');
    assert.deepEqual([open, dark], [false, false], 'Escape closes it, and shortcuts for the board are off');
    assert.deepEqual(errors, []);

    // Teardown
    await page.context().close();
  }
});

check('a question survives switching to the chalkboard and turning the phone', async () => {
  // Setup: wait for the first question with its two choices
  const page = await open(browser, {viewport: {width: 750, height: 323}, hash: 'inequalities'});
  await page.click('#go');
  await page.waitForSelector('.ask.open .pick', {timeout: 60000});
  const notes = () => page.evaluate(() => [...document.querySelectorAll('.ask.open .pick')].map(n => n.getAttribute('aria-label')).sort());
  const before = await notes();

  // Execute
  await page.click('#theme');
  await page.waitForTimeout(1500);
  const dark = await notes();
  await page.setViewportSize({width: 390, height: 844});
  await page.waitForTimeout(700);
  const turned = await notes(), seen = await board(page);
  await page.click('[data-pick=right]');
  await page.waitForSelector('.ask', {state: 'detached', timeout: 8000});

  // Test
  assert.equal(before.length, 2);
  assert.deepEqual([dark, turned], [before, before], 'the same two choices are still there');
  assert.equal(seen.hidden === seen.total || seen.offBoard > 0, false, 'the writing is back');
  assert.ok(seen.dark);
  assert.deepEqual(page.errors, []);

  // Teardown
  await page.context().close();
});

check('a phone on its side has a big board, with everything else beside it', async () => {
  for (const [width, height] of [[750, 323], [667, 310], [844, 390]]) {
    // Setup
    const page = await open(browser, {viewport: {width, height}, hash: 'inequalities'});
    const at = selector => page.$$eval(selector, all => all.map(e => e.getBoundingClientRect()).filter(r => r.width).map(r => ({left: r.left, right: r.right, top: r.top, bottom: r.bottom})));

    // Execute: the start of the first part, and the end of the rule, which has the most buttons
    const [board] = await at('#surface'), bar = await at('#back, #theme, #tabs, #go, #capR > *');
    await page.click('#tabs [data-seg="1"]');
    await page.waitForTimeout(2600);
    await playToEnd(page);
    const [room] = await at('#capL'), buttons = await at('.opts button'), [tabs] = await at('#tabs'), [tab] = await at('#tabs .cur');

    // Test
    const where = `(${width}x${height})`;
    assert.ok(board.right - board.left > width * 0.66, `the board is wide ${where}`);
    for (const b of [...bar, ...buttons]) assert.ok(b.left > board.right && b.right <= width && b.top >= 0 && b.bottom <= height, `everything is beside the board ${where}`);
    assert.equal(buttons.length, 4, 'two harder problems, replay and print');
    for (const b of buttons) assert.ok(b.top >= room.top && b.bottom <= room.bottom + 0.5, `no button is cut off: ${b.bottom} of ${room.bottom} ${where}`);
    assert.ok(tab.left >= tabs.left - 1 && tab.right <= tabs.right + 1, `the current tab is in view ${where}`);
    assert.deepEqual(page.errors, []);

    // Teardown
    await page.context().close();
  }
});

check('lines stay thick enough on a phone', async () => {
  // Setup
  const page = await open(browser, {viewport: {width: 844, height: 390}, hash: 'slope'});

  // Execute
  const widths = await page.evaluate(() => {
    const scale = new DOMMatrix(getComputedStyle(document.getElementById('scaler')).transform).a;
    return [...document.querySelectorAll('#strokes path')].filter(p => p.dataset.w >= 4).map(p => p.getAttribute('stroke-width') * scale);
  });

  // Test
  assert.ok(widths.length > 20, 'there are lines to measure');
  assert.ok(Math.min(...widths) >= 1.3, `the thinnest line is ${Math.min(...widths).toFixed(2)} px`);

  // Teardown
  await page.context().close();
});

check('the pen writes each part when the tutor says it', async () => {
  // Setup: the note "Built: × 2, then + 3. Undo: − 3, then ÷ 2" of the first rule. first[i] is the first stroke of its i-th part
  Ink.setFont(JSON.parse(readFileSync(new URL('../font.json', import.meta.url))));
  const segment = JSON.parse(readFileSync(new URL('../../Chalkwise/Content/Lessons/lesson-linear-equations.json', import.meta.url))).segments.find(g => g.id === 'rule');
  const {say, when} = segment.steps[0].beats[3], line = Ink.layoutSegment(segment, {w: 1780, h: 1000, portrait: false, look: 0, take: 0}).items.find(i => i.id === 'rule-0-3');
  let char = 0;
  const parts = when.write.map(([part, words]) => {
    char = line.layout.plain.indexOf(part, char) + 1;
    return {part, words, first: Ink.path(line.ink.strokes.find(s => s.at >= char - 1))};
  });
  const page = await open(browser, {hash: 'linear-equations'});
  await page.click('[data-seg="1"]');

  // Execute: note how much of the sentence was said when each part appeared
  const said = await page.evaluate(([parts, sentence]) => new Promise(resolve => {
    const seen = {}, began = performance.now();
    (function look() {
      const sub = document.getElementById('sub'), now = sub?.textContent === sentence ? sub.textContent.length - (sub.querySelector('em')?.textContent.length || 0) : -1;
      for (const {part, first} of parts) if (!(part in seen) && document.querySelector(`#strokes path[d="${first}"]`)?.getAttribute('visibility') === 'visible') seen[part] = now;
      Object.keys(seen).length === parts.length || performance.now() - began > 40000 ? resolve(seen) : requestAnimationFrame(look);
    })();
  }), [parts, say]);

  // Test
  let from = 0;
  for (const {part, words} of parts) {
    from = say.indexOf(words, from);
    assert.ok(said[part] > from, `"${part}" was written before the tutor said "${words}"`);
    assert.ok(said[part] < from + 45, `"${part}" was written long after the tutor said "${words}"`);
  }
  assert.deepEqual(page.errors, []);

  // Teardown
  await page.context().close();
});

check('every Algebra topic can be opened, and none is coming soon', async () => {
  for (const viewport of [WIDE, {width: 390, height: 844}]) {
    // Setup
    const page = await open(browser, {viewport, hash: 'algebra'});
    const topics = () => page.evaluate(() => [...document.querySelectorAll('#surface a[href^="#"]')].map(a => ({href: a.getAttribute('href').slice(1), label: a.textContent + (a.getAttribute('aria-label') || '')})));

    // Execute
    const list = await topics();
    await page.click('#surface a[href="#systems"]');
    await page.waitForSelector('#go');
    const tabs = await page.$$eval('#tabs [data-seg]', all => all.length);

    // Test
    assert.deepEqual(list.map(t => t.href), ALGEBRA);
    assert.ok(list.every(t => !/coming soon/.test(t.label)));
    assert.equal(tabs, 4, 'problem, rule and two harder ones');
    assert.deepEqual(page.errors, []);

    // Teardown
    await page.context().close();
  }
});

for (const {id, title, topics: expected, open: topic} of [
  {id: 'algebra-2', title: 'Algebra 2', topics: ALGEBRA_2, open: 'quadratic-formula'},
  {id: 'geometry', title: 'Geometry', topics: GEOMETRY, open: 'similar-triangles'},
]) check(`${title} opens from the start page, and none of its topics is coming soon`, async () => {
  for (const viewport of [WIDE, {width: 390, height: 844}]) {
    // Setup
    const page = await open(browser, {viewport});

    // Execute
    await page.click(`#surface a[href="#${id}"]`);
    await page.waitForSelector(`#surface a[href="#${expected[0]}"]`);
    const topics = await page.$$eval('#surface a[href^="#"]', all => all.map(a => a.getAttribute('href').slice(1)));
    const coming = await page.evaluate(() => (document.querySelector('#surface').innerHTML.match(/, coming soon/g) || []).length);
    await page.click(`#surface a[href="#${topic}"]`);
    await page.waitForSelector('#go');
    const back = await page.textContent('#backT');

    // Test
    assert.deepEqual(topics, expected);
    assert.equal(coming, 0);
    assert.equal(back, title);
    assert.deepEqual(page.errors, []);

    // Teardown
    await page.context().close();
  }
});

// What a person can see of a question.
const asked = page => page.evaluate(() => {
  const seen = el => !!el && getComputedStyle(el).visibility === 'visible' && +getComputedStyle(el).opacity > 0, q = s => document.querySelector(s);
  return {question: seen(q('.ask .sticky')), right: seen(q('[data-pick=right]')), wrong: seen(q('[data-pick=wrong]')), cross: seen(q('.cross')), tick: seen(q('.tick')), show: seen(q('#show')),
    first: q('.pick')?.dataset.pick, sub: document.getElementById('sub')?.textContent, step: q('#dots .cur, #dots [aria-current]')?.textContent};
});
const firstChoice = JSON.parse(readFileSync(new URL('../../Chalkwise/Content/Lessons/lesson-linear-equations.json', import.meta.url))).segments[0].steps[1];

check('the choices come after 2 quiet seconds, a wrong one is explained, and the right one goes on', async () => {
  // Setup
  const page = await open(browser, {hash: 'linear-equations', think: true}), {choice, beats} = firstChoice;
  await page.click('#go');

  // Execute
  const times = await page.evaluate(() => new Promise(resolve => {   // when the question was all said, and when the choices came
    let said = 0;
    (function look() {
      const sub = document.getElementById('sub'), open = document.querySelector('.ask.open');
      if (!said && document.querySelector('.ask') && sub.textContent && !sub.querySelector('em').textContent) said = performance.now();
      open ? resolve(performance.now() - said) : requestAnimationFrame(look);
    })();
    window.early = false;
    new MutationObserver(() => { const n = document.querySelector('.ask:not(.open) .pick'); if (n && getComputedStyle(n).visibility !== 'hidden') window.early = true; }).observe(document.getElementById('stickyHost'), {childList: true, subtree: true, attributes: true});
  }));
  const early = await page.evaluate(() => window.early);
  await page.waitForTimeout(700);
  const open1 = await asked(page);
  await page.click('[data-pick=wrong]');
  await page.waitForTimeout(700);
  const crossed = await asked(page);
  await page.waitForFunction(() => !document.querySelector('#sub em').textContent, null, {timeout: 15000});
  await page.waitForTimeout(700);
  const waiting = await asked(page);
  await page.click('[data-pick=wrong]', {force: true});              // a crossed one can't be picked again
  await page.click('[data-pick=right]');
  await page.waitForTimeout(400);
  const ticked = await asked(page);
  await page.waitForFunction(say => document.getElementById('sub').textContent === say, beats[0].say, {timeout: 5000});
  const after = await asked(page);

  // Test
  assert.ok(times > 1900 && times < 2600, `the choices came after ${Math.round(times)} ms`);
  assert.equal(early, false, 'the choices were visible too soon');
  assert.ok(open1.right && open1.wrong && open1.show, 'both choices and the way out are there');
  assert.ok(!open1.cross && !open1.tick, 'nothing gives the answer away');
  assert.ok(crossed.cross && !crossed.tick && crossed.right);
  assert.equal(crossed.sub, choice.why, 'the tutor says why');
  assert.ok(waiting.question && waiting.cross, 'the lesson waits for the other one');
  assert.ok(ticked.tick, 'the right one is ticked');
  assert.match(ticked.sub, /^Yes/);
  assert.equal(after.question, false, 'the notes are gone');
  assert.deepEqual(page.errors, []);

  // Teardown
  await page.context().close();
});

check('pausing, muting and the keyboard work during a question', async () => {
  // Setup
  const page = await open(browser, {hash: 'linear-equations', think: true, muted: true});
  await page.click('#go');
  await page.waitForSelector('.ask .sticky', {timeout: 60000});

  // Execute
  await page.waitForFunction(() => !document.querySelector('#sub em').textContent);
  await page.click('#pp');                                  // pause while the choices are on their way
  await page.waitForTimeout(2500);
  const paused = await asked(page);
  await page.click('#surface', {position: {x: 5, y: 5}});   // the board itself doesn't skip the question
  await page.click('#mute');                                // the question isn't said again
  await page.click('#pp');
  await page.waitForSelector('.ask.open .pick', {timeout: 3000});
  await page.waitForTimeout(500);
  const open1 = await asked(page);
  await page.keyboard.press(open1.first === 'right' ? '1' : '2');
  await page.waitForTimeout(400);
  const picked = await asked(page);
  await page.waitForSelector('.ask', {state: 'detached', timeout: 8000});

  // Test
  assert.ok(paused.question && !paused.right, 'no choices while paused');
  assert.ok(open1.right && open1.wrong);
  assert.ok(picked.tick && !picked.cross);
  assert.deepEqual(page.errors.filter(e => !/ERR_FAILED|ERR_FILE|Failed to load/.test(e)), []);

  // Teardown
  await page.context().close();
});

const mine = jobs.filter((_, i) => i % PARTS === PART - 1), count = mine.length;
await Promise.all(Array.from({length: AT_ONCE}, async () => {
  for (let job; (job = mine.shift());) {
    try { await job.body(); console.log('ok   ' + job.name); }
    catch (e) { failed++; console.log('FAIL ' + job.name + '\n     ' + String(e.message).split('\n')[0]); }
  }
}));
await browser.close();
console.log(failed ? `\n${failed} check(s) failed` : `\nall ${count} checks passed`);
process.exit(failed ? 1 : 0);
