// Checks the published site: node tests/live.test.mjs [url]
// Plays it in Playwright's Chromium and Firefox, then reopens each browser
// with no network to check it still works offline. Screenshots go to
// test-output/.
import { chromium, firefox } from 'playwright';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

const SITE = process.argv[2] || 'https://redrooster2508.github.io/offline-chess/';
const OTHER = new URL('/offline-chess-cache-check/', SITE).href; // a 404 on the same origin
const out = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'test-output');
fs.mkdirSync(out, { recursive: true });

let passes = 0, failures = 0;
async function test(name, fn) {
  try { await fn(); passes++; console.log('  ok   ' + name); }
  catch (e) { failures++; console.log('  FAIL ' + name + '\n       ' + String(e && e.message).split('\n')[0]); }
}
function assert(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }

// Helpers that run against window.__chess, the app's test hook.
const moves = page => page.evaluate(() => window.__chess.state.game.history.map(h => h.san));
async function center(page, sq) {
  const box = await page.locator('#board').boundingBox();
  const flipped = await page.evaluate(() => window.__chess.state.flipped);
  const f = sq.charCodeAt(0) - 97, r = +sq[1] - 1;
  const x = flipped ? 7 - f : f, y = flipped ? r : 7 - r;
  return { x: box.x + (x + 0.5) * box.width / 8, y: box.y + (y + 0.5) * box.height / 8 };
}
async function drag(page, from, to) {
  const a = await center(page, from), b = await center(page, to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 6 });
  await page.mouse.up();
}
const botDone = page => page.waitForFunction(() => {
  const s = window.__chess.state;
  return !s.thinking && (s.status.over || s.game.pos.side === s.human);
}, null, { timeout: 20000 });
const controlled = page => page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 20000 });
async function startGame(page, level) {
  if (!(await page.locator('#newDialog[open]').count())) await page.click('#newBtn');
  await page.locator('#newDialog input[name=mode][value=bot]').check({ force: true });
  await page.locator('#newDialog input[name=color][value=w]').check({ force: true });
  await page.locator(`#newDialog input[name=level][value="${level}"]`).check({ force: true });
  const before = await page.evaluateHandle(() => window.__chess.state.game);
  await page.click('#newDialog button[value=start]');
  await page.waitForFunction(g => !document.querySelector('dialog[open]') && window.__chess.state.game !== g, before);
}

console.log(SITE);
for (const [name, type] of [['Chromium', chromium], ['Firefox', firefox]]) {
  console.log(name);
  const browser = await type.launch();

  await test('loads with no errors, the bot plays, other apps\' caches are kept', async () => {
    const ctx = await browser.newContext();
    const p = await ctx.newPage();
    // Another app on the same origin (all GitHub Pages sites of a user share one).
    await p.goto(OTHER);
    await p.evaluate(() => Promise.all([caches.open('someone-else'), caches.open('offline-chess-v0')]));
    const errs = [];
    p.on('pageerror', e => errs.push(e.message));
    p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
    p.on('response', r => { if (r.status() >= 400) errs.push(r.status() + ' ' + r.url()); });
    await p.goto(SITE);
    await controlled(p);
    const keys = await p.evaluate(() => caches.keys());
    assert(keys.some(k => k.startsWith('offline-chess-') && k !== 'offline-chess-v0'), 'no cache of its own: ' + keys);
    assert(keys.includes('someone-else'), 'deleted another app\'s cache');
    assert(!keys.includes('offline-chess-v0'), 'kept its own old cache');
    await startGame(p, 3);
    await drag(p, 'e2', 'e4');
    await botDone(p);
    assert((await moves(p)).length === 2, 'bot replied');
    assert(!errs.length, errs.join(' | '));
    await ctx.close();
  });

  await test('reopened with no network, the game is kept and the bot plays', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'offline-chess-'));
    try {
      let ctx = await type.launchPersistentContext(dir);
      let p = ctx.pages()[0] || await ctx.newPage();
      await p.goto(SITE);
      await controlled(p);
      await startGame(p, 3);
      await drag(p, 'e2', 'e4');
      await botDone(p);
      await ctx.close();

      // A proxy nobody listens on, so every request fails as with no connection.
      // (Playwright's offline switch makes Firefox refuse to navigate at all.)
      ctx = await type.launchPersistentContext(dir, { proxy: { server: 'http://127.0.0.1:9' } });
      p = ctx.pages()[0] || await ctx.newPage();
      await p.goto(SITE);
      await p.waitForSelector('.piece');
      const net = await p.evaluate(() => fetch('/offline-chess-network-check', { cache: 'no-store' }).then(() => 'up', () => 'down'));
      assert(net === 'down', 'the network was still reachable');
      assert((await moves(p)).length === 2, 'saved game not restored');
      await startGame(p, 4);
      await drag(p, 'd2', 'd4');
      await botDone(p);
      assert((await moves(p)).length === 2, 'bot replied');
      assert(await p.evaluate(() => !window.__chess.Bot.failed), 'bot fell back to the page');
      await ctx.close();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  await test('manifest and icons load', async () => {
    const p = await browser.newPage();
    await p.goto(SITE);
    const m = await p.evaluate(async () => {
      const res = await fetch('manifest.webmanifest');
      const json = await res.json();
      const icons = await Promise.all(json.icons.map(i => fetch(i.src).then(r => r.ok)));
      return { display: json.display, icons };
    });
    assert(m.display === 'standalone' && m.icons.every(Boolean));
    await p.close();
  });

  await test('screenshot', async () => {
    const phone = name === 'Chromium';
    const ctx = await browser.newContext(phone
      ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, colorScheme: 'dark' }
      : { viewport: { width: 1280, height: 800 } });
    const p = await ctx.newPage();
    await p.goto(SITE);
    await startGame(p, 2);
    await drag(p, 'g1', 'f3');
    await botDone(p);
    await p.waitForTimeout(400);
    await p.screenshot({ path: path.join(out, `live-${name.toLowerCase()}-${phone ? 'phone-dark' : 'desktop'}.png`) });
    await ctx.close();
  });

  await browser.close();
}

console.log(`\n${passes} passed, ${failures} failed. Screenshots: ${out}`);
process.exit(failures ? 1 : 0);
