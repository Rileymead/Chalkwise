// Browser test for the built page. Run with:  node web/tests/e2e.mjs [folder for screenshots]
// It plays every part of every lesson in a real (headless) browser and checks what
// a person would see. Each check has four parts (SETT): Setup, Execute, Test, Teardown.
// It needs Playwright, and web/index.html built by web/build.py.
import {createRequire} from 'node:module';
import {mkdirSync} from 'node:fs';
import assert from 'node:assert/strict';
const {chromium} = createRequire(import.meta.url)('playwright');

const PAGE = new URL('../index.html', import.meta.url).href;
const SHOTS = process.argv[2];
if (SHOTS) mkdirSync(SHOTS, {recursive: true});
const LESSONS = ['linear-equations', 'slope', 'factoring-quadratics'];
const WIDE = {width: 1440, height: 900}, TALL = {width: 1024, height: 1366};
let failed = 0;

// Opens the page muted and fast, and collects anything the page complains about.
async function open(browser, {viewport = WIDE, colorScheme = 'light', reducedMotion = 'no-preference', blockFonts = false, hash = ''} = {}) {
  const context = await browser.newContext({viewport, colorScheme, reducedMotion});
  const page = await context.newPage();
  page.errors = [];
  page.on('pageerror', e => page.errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !(blockFonts && /ERR_FAILED|Failed to load resource/.test(m.text()))) page.errors.push(m.text()); });
  if (blockFonts) await context.route(/fonts\.(googleapis|gstatic)\.com/, route => route.abort());
  await page.addInitScript(() => { localStorage.setItem('chalkwise.speed', '1.5'); localStorage.setItem('chalkwise.muted', 'true'); });
  await page.goto(PAGE + (hash ? '#' + hash : ''));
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
    if (await page.$('#think')) await page.click('#think');
    if (await page.$('#toConcepts')) return;
  }
  throw new Error('the part never finished');
}

async function check(name, body) {
  try { await body(); console.log('ok   ' + name); }
  catch (e) { failed++; console.log('FAIL ' + name + '\n     ' + String(e.message).split('\n')[0]); }
}

const browser = await chromium.launch();

// Every part of every lesson, on both board shapes and in both themes (lessons run side by side to save time).
for (const [label, options] of [['wide light', {}], ['tall dark', {viewport: TALL, colorScheme: 'dark'}]]) {
  await Promise.all(LESSONS.map(lesson => check(`${lesson}: all four parts finish fully drawn (${label})`, async () => {
    // Setup
    const page = await open(browser, {...options, hash: lesson});
    let worstGap = 0, samples = 0;

    for (let part = 0; part < 4; part++) {
      // Execute
      if (part) { await page.click(`#tabs [data-seg="${part}"]`); await page.waitForTimeout(2600); }
      await playToEnd(page, async () => { const gap = await penGap(page); if (gap != null) { samples++; worstGap = Math.max(worstGap, gap); } });
      await page.waitForTimeout(700);
      const seen = await board(page);
      if (SHOTS) await page.screenshot({path: `${SHOTS}/${lesson}-${part}-${label.replace(' ', '-')}.png`});

      // Test
      assert.ok(seen.total > 20, `part ${part}: something is written`);
      assert.equal(seen.hidden + seen.partial, 0, `part ${part}: every stroke is finished`);
      assert.equal(seen.offBoard, 0, `part ${part}: nothing is off the board`);
      assert.equal(seen.dark, label.includes('dark'), `part ${part}: right theme`);
    }
    assert.ok(samples > 20, 'the pen was seen writing');
    assert.ok(worstGap < 3, `the pen tip stays on the stroke (worst gap ${worstGap.toFixed(1)})`);
    assert.deepEqual(page.errors, [], 'no errors on the page');

    // Teardown
    await page.context().close();
  })));
}

await check('the board works without web fonts or any other network', async () => {
  // Setup
  const page = await open(browser, {blockFonts: true}), requests = [];
  page.on('request', r => { if (!r.url().startsWith('file:') && !/fonts\.(googleapis|gstatic)\.com/.test(r.url())) requests.push(r.url()); });

  // Execute
  await page.waitForTimeout(2500);
  const menu = await board(page);
  await page.evaluate(() => { location.hash = 'slope'; });
  await page.waitForTimeout(1500);
  await playToEnd(page);
  await page.waitForTimeout(700);
  const lesson = await board(page);

  // Test
  assert.ok(menu.total > 100 && menu.hidden === 0, 'the menu is written');
  assert.equal(lesson.hidden + lesson.partial, 0, 'the lesson is fully drawn');
  assert.deepEqual(requests, [], 'nothing else is fetched');
  assert.deepEqual(page.errors, []);

  // Teardown
  await page.context().close();
});

await check('the theme button, replay and step dots work in the middle of a sketch', async () => {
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

await check('with reduced motion, writing appears at once and the lesson still plays', async () => {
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

await check('earlier steps are dimmed while a new one is written, and a wipe leaves a faint trace', async () => {
  // Setup
  const page = await open(browser, {hash: 'linear-equations'});
  const look = () => page.evaluate(() => ({dim: document.querySelectorAll('#strokes g.dim').length, ghosts: document.querySelectorAll('#ghost path').length, resting: document.getElementById('pen').classList.contains('rest')}));

  // Execute
  await page.click('#go');
  await page.waitForFunction(() => document.getElementById('pen').classList.contains('rest'), null, {timeout: 15000});
  const first = await look();
  await page.waitForSelector('#think', {timeout: 60000});
  await page.click('#think');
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

await check('lines stay thick enough on a phone', async () => {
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

await browser.close();
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);
