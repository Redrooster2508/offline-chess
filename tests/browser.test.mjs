// Browser tests: node tests/browser.test.mjs [chromium|firefox ...]
// Serves the app from this folder, then plays it with a real mouse in
// Playwright's Chromium and Firefox. Screenshots go to test-output/.
import { chromium, firefox } from 'playwright';
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'test-output');
fs.mkdirSync(out, { recursive: true });

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((req, res) => {
  let file = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (file.endsWith('/')) file += 'index.html';
  const full = path.join(root, file);
  if (!full.startsWith(root) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(full)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  fs.createReadStream(full).pipe(res);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}/`;

let passes = 0, failures = 0;
async function test(name, fn) {
  try { await fn(); passes++; console.log('  ok   ' + name); }
  catch (e) { failures++; console.log('  FAIL ' + name + '\n       ' + String(e && e.message).split('\n')[0]); }
}
function assert(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }

// Helpers that run against window.__chess, the app's test hook.
const live = page => page.evaluate(() => {
  const s = window.__chess.state;
  return { sans: s.game.history.map(h => h.san), fen: s.game.pos.fen(), side: s.game.pos.side, human: s.human, mode: s.mode,
    thinking: s.thinking, view: s.view, flipped: s.flipped, over: s.status.over, reason: s.status.reason, winner: s.status.winner };
});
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
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 });
  await page.mouse.move(b.x, b.y, { steps: 4 });
  await page.mouse.up();
}
async function click(page, sq) {
  const a = await center(page, sq);
  await page.mouse.click(a.x, a.y);
}
const botDone = page => page.waitForFunction(() => {
  const s = window.__chess.state;
  return !s.thinking && (s.status.over || s.game.pos.side === s.human);
}, null, { timeout: 15000 });
async function startGame(page, { mode = 'bot', color = 'w', level = 1, clock = 'off' } = {}) {
  if (!(await page.locator('#newDialog[open]').count())) await page.click('#newBtn');
  await page.locator(`#newDialog input[name=mode][value=${mode}]`).check({ force: true });
  await page.locator(`#newDialog input[name=clock][value="${clock}"]`).check({ force: true });
  if (mode === 'bot') {
    await page.locator(`#newDialog input[name=color][value=${color}]`).check({ force: true });
    await page.locator(`#newDialog input[name=level][value="${level}"]`).check({ force: true });
  }
  const before = await page.evaluateHandle(() => window.__chess.state.game);
  await page.click('#newDialog button[value=start]');
  // The game starts on the dialog's close event, a moment after it shuts.
  await page.waitForFunction(g => !document.querySelector('dialog[open]') && window.__chess.state.game !== g, before);
}
const clocks = page => page.evaluate(() => {
  const read = c => { const e = document.querySelector(`.clock[data-color="${c}"]`); return e && { text: e.textContent, running: e.classList.contains('running'), low: e.classList.contains('low') }; };
  const s = window.__chess.state;
  return { w: read(0), b: read(1), left: s.clock && s.clock.left.slice(), running: s.clock && s.clock.running };
});
const setHidden = (page, hidden) => page.evaluate(h => {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => h });
  document.dispatchEvent(new Event('visibilitychange'));
}, hidden);
async function loadText(page, text) {
  await page.click('#pgnBtn');
  await page.fill('#pgnIn', text);
  await page.click('#loadPgn');
  await page.waitForFunction(() => !document.querySelector('#pgnDialog[open]'));
}
async function noSideScroll(page) {
  return page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
}

const engines = process.argv.slice(2).length ? process.argv.slice(2) : ['chromium', 'firefox'];
for (const name of engines) {
  const type = name === 'firefox' ? firefox : chromium;
  console.log(`\n${name}`);
  const browser = await type.launch();
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(BASE);

  await test('first visit opens the new game dialog', async () => {
    await page.waitForSelector('#newDialog[open]');
    assert(await page.locator('#levelPicker input').count() === 6);
    assert(!(await page.locator('#installBtn').isVisible()) || name === 'chromium', 'no install button where installing is impossible');
    await page.waitForTimeout(300); // let the dialog finish fading in
    await page.screenshot({ path: `${out}/${name}-new-game.png` });
  });

  await test('drag a piece; the bot replies', async () => {
    await startGame(page, { level: 3 });
    assert(await page.locator('.piece').count() === 32);
    await drag(page, 'e2', 'e4');
    let s = await live(page);
    assert(s.sans[0] === 'e4', 'played ' + s.sans);
    await botDone(page);
    s = await live(page);
    assert(s.sans.length === 2, 'bot replied: ' + s.sans);
    assert((await page.textContent('#statusTitle')).includes('Your move'));
  });

  await test('tap a piece, see its moves, tap the square', async () => {
    await click(page, 'g1');
    assert(await page.locator('.mark.sel').count() === 1);
    assert(await page.locator('.mark.dot').count() >= 2, 'legal move dots');
    await click(page, 'f3');
    const s = await live(page);
    assert(s.sans[2] === 'Nf3', s.sans.join(' '));
    await botDone(page);
  });

  await test('an illegal move is refused', async () => {
    const before = (await live(page)).sans.length;
    await drag(page, 'f3', 'f6');
    await page.waitForTimeout(150);
    assert((await live(page)).sans.length === before);
    assert(await page.locator('.piece.wN').count() === 2);
  });

  await test('undo takes back your move and the reply', async () => {
    await page.click('#undoBtn');
    const s = await live(page);
    assert(s.sans.length === 2 && s.side === 0, s.sans.join(' '));
  });

  await test('reviewing earlier moves, then back to the game', async () => {
    await page.click('.mv[data-ply="1"]');
    let s = await live(page);
    assert(s.view === 1);
    assert((await page.textContent('#statusDetail')).includes('Viewing'), 'status says viewing');
    assert(await page.locator('.piece').count() === 32);
    await page.keyboard.press('ArrowLeft');
    assert((await live(page)).view === 0);
    await click(page, 'e4');
    s = await live(page);
    assert(s.view === null, 'click returns to the game');
  });

  await test('hint draws an arrow', async () => {
    await page.click('#hintBtn');
    await page.waitForSelector('.arrows .hint', { timeout: 8000 });
    await page.screenshot({ path: `${out}/${name}-hint.png` });
  });

  await test('right-drag draws arrows and circles; left click clears them', async () => {
    const a = await center(page, 'd2'), b = await center(page, 'd4');
    await page.mouse.move(a.x, a.y);
    await page.mouse.down({ button: 'right' });
    await page.mouse.move(b.x, b.y, { steps: 3 });
    await page.mouse.up({ button: 'right' });
    await page.mouse.click(b.x, b.y, { button: 'right' });
    assert(await page.locator('.arrows .ann').count() === 1 && await page.locator('.arrows .ring').count() === 1);
    await click(page, 'h6');
    assert(await page.locator('.arrows .ann, .arrows .ring').count() === 0);
  });

  await test('promotion picker', async () => {
    await loadText(page, '8/4P1k1/8/8/8/8/8/4K3 w - - 0 1');
    await drag(page, 'e7', 'e8');
    await page.waitForSelector('.promo:not([hidden]) .promo-choice');
    assert(await page.locator('.promo-choice').count() === 4);
    await page.screenshot({ path: `${out}/${name}-promotion.png` });
    await page.click('.promo-choice[aria-label="Promote to knight"]');
    const s = await live(page);
    assert(s.sans[0] === 'e8=N+', s.sans.join(' '));
    await botDone(page);
  });

  await test('checkmate ends the game', async () => {
    await loadText(page, '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1');
    await drag(page, 'a1', 'a8');
    await page.waitForSelector('#overDialog[open]', { timeout: 4000 });
    assert((await page.textContent('#overTitle')) === 'You win!');
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${out}/${name}-game-over.png` });
    await page.click('#overDialog button[value=review]');
    assert((await live(page)).reason === 'checkmate');
    assert(await page.locator('.mark.check').count() === 1);
  });

  await test('playing as Black: the bot opens and the board turns', async () => {
    await startGame(page, { color: 'b', level: 2 });
    await botDone(page);
    const s = await live(page);
    assert(s.flipped && s.human === 1 && s.sans.length === 1, JSON.stringify(s));
    const a8 = await center(page, 'a8'), box = await page.locator('#board').boundingBox();
    assert(a8.y > box.y + box.height / 2, 'a8 at the bottom');
  });

  await test('resign', async () => {
    await page.click('#resignBtn');
    await page.click('#confirmDialog button[value=ok]');
    await page.waitForSelector('#overDialog[open]');
    assert((await page.textContent('#overTitle')) === 'The bot wins');
    await page.click('#overDialog button[value=review]');
    await page.click('#undoBtn');
    assert(!(await live(page)).over, 'undo takes the resignation back');
  });

  await test('the game survives a reload', async () => {
    await startGame(page, { level: 1 });
    await drag(page, 'd2', 'd4');
    await botDone(page);
    const before = await live(page);
    await page.reload();
    await page.waitForSelector('.piece');
    const after = await live(page);
    assert(after.fen === before.fen && after.sans.join() === before.sans.join(), after.sans.join(' '));
    assert(!(await page.locator('dialog[open]').count()), 'no dialog on return');
  });

  await test('save and load PGN', async () => {
    await page.click('#pgnBtn');
    const pgn = await page.inputValue('#pgnOut');
    assert(/\[White "You"\]/.test(pgn) && /1\. d4 /.test(pgn), pgn);
    assert((await page.inputValue('#fenOut')).split(' ').length === 6);
    await page.fill('#pgnIn', '1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6');
    await page.click('#loadPgn');
    let s = await live(page);
    assert(s.sans.length === 6 && s.human === 0, s.sans.join(' '));
    await page.click('#pgnBtn');
    await page.fill('#pgnIn', '1. e4 e5 2. Ke3');
    await page.click('#loadPgn');
    assert((await page.textContent('#pgnError')).includes('Ke3'), 'error shown');
    await page.click('#pgnDialog button[value=close]');
    await drag(page, 'h5', 'f7');
    s = await live(page);
    assert(s.reason === 'checkmate', 'scholar\'s mate');
    await page.waitForSelector('#overDialog[open]');
    await page.click('#overDialog button[value=review]');
  });

  await test('two players on one device, with the board turning', async () => {
    await startGame(page, { mode: 'local' });
    await page.click('#settingsBtn');
    await page.locator('#settingsDialog input[name=autoFlip]').check({ force: true });
    await page.click('#settingsDialog button[value=done]');
    await drag(page, 'e2', 'e4');
    await page.waitForFunction(() => window.__chess.state.flipped === true);
    await drag(page, 'c7', 'c5');
    await page.waitForFunction(() => window.__chess.state.flipped === false);
    const s = await live(page);
    assert(s.sans.join() === 'e4,c5' && !s.thinking, s.sans.join(' '));
    assert((await page.textContent('#statusTitle')).startsWith('White to move'));
    await page.click('#undoBtn');
    assert((await live(page)).sans.length === 1, 'undo one move in two-player games');
  });

  await test('settings: coordinates, board colours, dark mode', async () => {
    await page.click('#settingsBtn');
    await page.locator('#settingsDialog input[name=coords]').uncheck({ force: true });
    await page.locator('#settingsDialog input[name=board][value=ocean]').check({ force: true });
    await page.locator('#settingsDialog input[name=theme][value=dark]').check({ force: true });
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${out}/${name}-settings-dark.png` });
    await page.click('#settingsDialog button[value=done]');
    assert(await page.locator('.coord:visible').count() === 0, 'coordinates hidden');
    const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    assert(bg === 'rgb(21, 20, 18)', bg);
    const dark = await page.evaluate(() => getComputedStyle(document.querySelector('.sq.dark')).backgroundColor);
    assert(dark === 'rgb(122, 150, 178)', dark);
    await page.screenshot({ path: `${out}/${name}-desktop-dark.png` });
    await page.click('#settingsBtn');
    await page.locator('#settingsDialog input[name=coords]').check({ force: true });
    await page.locator('#settingsDialog input[name=board][value=walnut]').check({ force: true });
    await page.locator('#settingsDialog input[name=theme][value=system]').check({ force: true });
    await page.locator('#settingsDialog input[name=autoFlip]').uncheck({ force: true });
    await page.click('#settingsDialog button[value=done]');
  });

  await test('desktop layout fits the window', async () => {
    await startGame(page, { level: 3, clock: '90+30' });
    for (const mv of [['e2', 'e4'], ['g1', 'f3'], ['f1', 'c4']]) { await drag(page, mv[0], mv[1]); await botDone(page); }
    const c = await clocks(page); // 30 s added after each of the three moves each
    assert(c.left[0] > 5400000 + 80000 && c.left[1] > 5400000 + 80000, 'increments: ' + c.left);
    assert(c.w.text.startsWith('1:31:') || c.w.text.startsWith('1:30:'), c.w.text);
    for (const [w, h] of [[1280, 800], [1920, 1080], [1024, 700]]) {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(100);
      const board = await page.locator('#board').boundingBox(), panel = await page.locator('.panel').boundingBox();
      assert(await noSideScroll(page), `no sideways scroll at ${w}x${h}`);
      assert(board.y + board.height <= h, `board fits vertically at ${w}x${h}`);
      assert(panel.x >= board.x + board.width, `panel beside board at ${w}x${h}`);
      await page.screenshot({ path: `${out}/${name}-desktop-${w}.png` });
    }
  });

  await test('no errors in the console', async () => {
    assert(!errors.length, errors.join(' | '));
  });
  await context.close();

  // Clocks, on Playwright's fake clock so minutes pass at once.
  async function timedGame(opts) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const p = await ctx.newPage();
    await p.clock.install();
    await p.goto(BASE);
    await startGame(p, opts);
    return [ctx, p];
  }
  const seconds = text => text.split(':').reduce((a, b) => a * 60 + +b, 0);

  await test('blitz: the clocks start after White\'s first move, then run for the side to move', async () => {
    const [ctx, p] = await timedGame({ level: 1, clock: '2' });
    let c = await clocks(p);
    assert(c.w.text === '2:00' && c.b.text === '2:00' && !c.w.running && !c.b.running, JSON.stringify(c));
    await p.clock.fastForward(5000);
    assert((await clocks(p)).w.text === '2:00', 'no clock before the first move');
    assert(await p.locator('#undoBtn').isDisabled(), 'no takebacks');
    await drag(p, 'e2', 'e4');
    await botDone(p);
    c = await clocks(p);
    assert(c.running === 0 && c.w.running && !c.b.running, 'White\'s clock runs: ' + JSON.stringify(c));
    assert(c.left[1] < 120000 && c.left[1] > 110000, 'the bot used a little time: ' + c.left[1]);
    await p.clock.fastForward(10000);
    c = await clocks(p);
    assert(['1:49', '1:50'].includes(c.w.text), 'White after 10 s: ' + c.w.text);
    await drag(p, 'd2', 'd4');
    c = await clocks(p);
    assert(c.running === 1 && c.b.running && !c.w.running, 'Black\'s clock runs after White moves');
    await botDone(p);
    assert((await p.textContent('#statusDetail')).replace(/\u00a0/g, ' ').includes('Blitz 2 min'));
    await p.click('#pgnBtn');
    assert((await p.inputValue('#pgnOut')).includes('[TimeControl "120"]'), 'PGN time control');
    await p.keyboard.press('Escape');
    await p.screenshot({ path: `${out}/${name}-blitz.png` });
    await ctx.close();
  });

  await test('running out of time loses', async () => {
    const [ctx, p] = await timedGame({ level: 1, clock: '2' });
    await drag(p, 'e2', 'e4');
    await botDone(p);
    await p.clock.fastForward(121000);
    await p.clock.runFor(1000); // fires timers set during the jump
    await p.waitForSelector('#overDialog[open]');
    const s = await live(p), c = await clocks(p);
    assert(s.over && s.reason === 'time' && s.winner === 1, JSON.stringify(s));
    assert(await p.textContent('#overTitle') === 'The bot wins');
    assert(await p.textContent('#overDetail') === 'You ran out of time.');
    assert(c.w.text === '0:00.0' && c.w.low && !c.w.running && !c.b.running, JSON.stringify(c));
    await p.waitForTimeout(300);
    await p.screenshot({ path: `${out}/${name}-flag.png` });
    await p.click('#overDialog button[value=review]');
    await p.click('#pgnBtn');
    const pgn = await p.inputValue('#pgnOut');
    assert(pgn.includes('[Result "0-1"]') && pgn.includes('[Termination "time forfeit"]'), pgn.split('\n').slice(0, 10).join(' '));
    await ctx.close();
  });

  await test('out of time against a lone king is a draw; play again keeps the clock', async () => {
    const [ctx, p] = await timedGame({ mode: 'local', clock: '5' });
    await p.evaluate(() => { window.__chess.state.game = new window.__chess.C.Game('kr6/8/8/8/8/8/8/K7 w - - 0 1'); });
    await p.keyboard.press('f');
    await p.keyboard.press('f'); // redraws the board
    await drag(p, 'a1', 'a2');
    assert((await live(p)).sans[0] === 'Ka2');
    await p.clock.fastForward(301000);
    await p.clock.runFor(1000); // fires timers set during the jump
    await p.waitForSelector('#overDialog[open]');
    const s = await live(p);
    assert(s.over && s.reason === 'timeDraw' && s.winner === -1, JSON.stringify(s));
    assert(await p.textContent('#overDetail') === 'Black ran out of time, but White can\'t checkmate with what\'s left.');
    const finished = await p.evaluateHandle(() => window.__chess.state.game);
    await p.click('#overDialog button[value=rematch]');
    await p.waitForFunction(g => !document.querySelector('dialog[open]') && window.__chess.state.game !== g, finished);
    const c = await clocks(p);
    assert(c.w.text === '5:00' && c.b.text === '5:00' && c.running === -1 && (await live(p)).mode === 'local', 'rematch: ' + JSON.stringify(c));
    await ctx.close();
  });

  await test('the clock stops while the app is hidden, and survives a reload', async () => {
    const [ctx, p] = await timedGame({ level: 1, clock: '10' });
    await drag(p, 'e2', 'e4');
    await botDone(p);
    await p.clock.fastForward(30000);
    const before = seconds((await clocks(p)).w.text);
    assert(before >= 569 && before <= 570, 'after 30 s: ' + before);
    await setHidden(p, true);
    await p.clock.fastForward(120000);
    await setHidden(p, false);
    let c = await clocks(p);
    assert(Math.abs(seconds(c.w.text) - before) <= 1, `hidden for 2 min: ${before} s, then ${c.w.text}`);
    await p.reload();
    await p.waitForSelector('.piece');
    c = await clocks(p);
    assert(Math.abs(seconds(c.w.text) - before) <= 2 && c.running === 0 && c.w.running, 'after reload: ' + JSON.stringify(c));
    assert((await live(p)).sans.length === 2);
    await ctx.close();
  });

  // Phone size, light and dark.
  for (const scheme of ['light', 'dark']) {
    await test(`phone layout (${scheme})`, async () => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: scheme, hasTouch: name === 'chromium', isMobile: name === 'chromium' });
      const p = await ctx.newPage();
      await p.goto(BASE);
      await p.waitForSelector('#newDialog[open]');
      assert(await noSideScroll(p), 'dialog: no sideways scroll');
      await p.waitForTimeout(300);
      await p.screenshot({ path: `${out}/${name}-phone-new-${scheme}.png` });
      await startGame(p, { level: 1, clock: '5' });
      await drag(p, 'e2', 'e4');
      await botDone(p);
      await drag(p, 'd2', 'd4');
      await botDone(p);
      const board = await p.locator('#board').boundingBox();
      assert(board.width >= 370 && board.x >= 0 && board.x + board.width <= 390, `board ${board.width}px wide at x ${board.x}`);
      for (const box of await p.locator('.clock').evaluateAll(els => els.map(e => e.getBoundingClientRect().toJSON()))) {
        assert(box.x >= 0 && box.x + box.width <= 390, `clock inside the screen: ${box.x}+${box.width}`);
      }
      assert(await noSideScroll(p), 'no sideways scroll');
      await p.screenshot({ path: `${out}/${name}-phone-${scheme}.png`, fullPage: true });
      await p.click('#pgnBtn');
      assert(await noSideScroll(p), 'PGN dialog: no sideways scroll');
      await p.waitForTimeout(300);
      await p.screenshot({ path: `${out}/${name}-phone-pgn-${scheme}.png` });
      await ctx.close();
    });
  }

  if (name === 'chromium') {
    await test('tap to move on a touch screen', async () => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
      const p = await ctx.newPage();
      await p.goto(BASE);
      await startGame(p, { level: 1 });
      for (const sq of ['e2', 'e4']) { const c = await center(p, sq); await p.touchscreen.tap(c.x, c.y); }
      assert((await live(p)).sans[0] === 'e4');
      await ctx.close();
    });

    await test('works offline once visited', async () => {
      const ctx = await browser.newContext();
      const p = await ctx.newPage();
      await p.goto(BASE);
      await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
      await p.reload(); // now served through the service worker
      await p.waitForFunction(() => !!navigator.serviceWorker.controller);
      await ctx.setOffline(true);
      await p.reload();
      await p.waitForSelector('.piece');
      await startGame(p, { level: 3 });
      await drag(p, 'e2', 'e4');
      await botDone(p);
      assert((await live(p)).sans.length === 2, 'bot plays offline');
      const icon = await p.evaluate(() => fetch('icons/icon-192.png').then(r => r.ok));
      assert(icon, 'icon cached');
      await ctx.close();
    });

    await test('manifest makes it installable', async () => {
      const p = await browser.newPage();
      await p.goto(BASE);
      const m = await p.evaluate(() => fetch('manifest.webmanifest').then(r => r.json()));
      assert(m.icons.some(i => i.sizes === '512x512') && m.display === 'standalone' && m.start_url);
      for (const i of m.icons) assert(await p.evaluate(src => fetch(src).then(r => r.ok), i.src), i.src);
      await p.close();
    });
  }

  await test('opened straight from disk (file://), the bot still plays', async () => {
    const ctx = await browser.newContext();
    const p = await ctx.newPage();
    const errs = [];
    p.on('pageerror', e => errs.push(e.message));
    await p.goto(pathToFileURL(path.join(root, 'index.html')).href);
    await startGame(p, { level: 4 });
    await drag(p, 'e2', 'e4');
    await botDone(p);
    assert((await live(p)).sans.length === 2, 'bot replied');
    const usedWorker = await p.evaluate(() => !window.__chess.Bot.failed);
    console.log('       bot ran in a ' + (usedWorker ? 'worker' : 'fallback on the page'));
    assert(!errs.length, errs.join(' | '));
    await ctx.close();
  });

  await browser.close();
}

server.close();
console.log(`\n${passes} passed, ${failures} failed. Screenshots: ${out}`);
process.exit(failures ? 1 : 0);
