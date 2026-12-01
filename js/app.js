/*
 * The page: board, controls, dialogs, saving, and talking to the bot.
 */
(function () {
  'use strict';

  var C = ChessModule();
  var E = EngineModule(C);
  var WHITE = C.WHITE, BLACK = C.BLACK;
  var STORE_KEY = 'offline-chess:v1';
  var BOT_MIN_DELAY = 450; // ms; instant replies feel abrupt
  var LETTER = ' PNBRQK';
  var PIECE_NAMES = ['', 'pawn', 'knight', 'bishop', 'rook', 'queen', 'king'];
  var START_COUNT = [0, 8, 2, 2, 2, 1, 1];
  var POINTS = [0, 1, 3, 3, 5, 9, 0];
  var LEVEL_TEXT = [
    '',
    'Just learning the moves. Leaves pieces hanging and often misses yours.',
    'Grabs loose pieces and protects its own, but doesn\'t plan ahead.',
    'Looks a couple of moves ahead and knows some openings.',
    'Solid tactics; rarely gives anything away for free.',
    'Thinks about a second per move and spots most tactics.',
    'Thinks up to three seconds per move. Hard to beat.'
  ];
  var BOARDS = [['walnut', 'Walnut', '#ecd9b9', '#b38660'], ['moss', 'Moss', '#e9ecd3', '#7b975c'],
    ['ocean', 'Ocean', '#dee6ee', '#7a96b2'], ['slate', 'Slate', '#dcdbe0', '#8b8a9b'], ['rose', 'Rose', '#f1dfda', '#b9817a']];
  var REASONS = {
    checkmate: 'by checkmate', stalemate: 'Stalemate: no legal moves, but not in check.',
    insufficient: 'Neither side has enough pieces left to checkmate.', fifty: '50 moves without a capture or pawn move.',
    repetition: 'The same position came up three times.', resign: 'by resignation', time: 'on time'
  };
  // Time controls: minutes each, plus seconds added after every move.
  // Names use no-break spaces so they wrap as one.
  var CLOCKS = {
    '2': { min: 2, inc: 0, name: 'Blitz 2 min' },
    '5': { min: 5, inc: 0, name: 'Blitz 5 min' },
    '10': { min: 10, inc: 0, name: 'Blitz 10 min' },
    '90+30': { min: 90, inc: 30, name: 'Full round 90+30' }
  };

  var $ = function (id) { return document.getElementById(id); };

  var settings = { board: 'walnut', theme: 'system', legal: true, coords: true, sound: true, autoFlip: false };
  var setup = { mode: 'bot', color: 'w', level: 3, clock: 'off' }; // last choices in the new game dialog
  var state = {
    game: new C.Game(),
    mode: 'bot',
    human: WHITE,
    level: 3,
    flipped: false,
    view: null,       // ply being reviewed, or null for the live position
    selected: -1,
    resigned: -1,     // colour that resigned
    clock: null,      // timed games only; see makeClock
    flagged: -1,      // colour that ran out of time
    status: { over: false },
    thinking: false,  // the bot is choosing a move
    hintPending: false,
    hint: null,       // { from, to } arrow
    arrows: [],
    circles: [],
    overShown: false,
    token: 0          // bumped to drop stale bot replies
  };

  // ---------------------------------------------------------------- the bot

  var Bot = {
    worker: null, failed: false, url: null, id: 0, cb: null, busy: false, req: null, local: null,
    start: function () {
      if (this.worker || this.failed) return;
      try {
        if (!this.url) this.url = URL.createObjectURL(new Blob([engineWorkerSource()], { type: 'text/javascript' }));
        this.worker = new Worker(this.url);
        this.worker.onmessage = function (e) { if (e.data.id === Bot.id) Bot.finish(e.data); };
        this.worker.onerror = function (e) { e.preventDefault(); Bot.fallback(); };
      } catch (err) {
        this.fallback();
      }
    },
    ask: function (req, cb) {
      this.cancel();
      req.id = ++this.id;
      this.req = req;
      this.cb = cb;
      this.busy = true;
      this.start();
      if (this.worker) this.worker.postMessage(req);
      else this.runHere(req);
    },
    // Without a worker the bot thinks on the page, which pauses it briefly.
    runHere: function (req) {
      var self = this;
      setTimeout(function () {
        if (req.id !== self.id) return;
        if (!self.local) self.local = new E.Engine(18);
        var res = E.think(self.local, req);
        res.id = req.id;
        self.finish(res);
      }, 60);
    },
    finish: function (res) {
      var cb = this.cb;
      this.busy = false;
      this.cb = null;
      if (cb) cb(res);
    },
    cancel: function () {
      if (!this.busy) return;
      this.busy = false;
      this.cb = null;
      this.id++;
      // A search can't be interrupted, so the worker is replaced.
      if (this.worker) { this.worker.terminate(); this.worker = null; }
    },
    fallback: function () {
      this.failed = true;
      if (this.worker) { this.worker.terminate(); this.worker = null; }
      if (this.busy && this.req) this.runHere(this.req);
    }
  };

  function stopThinking() {
    state.token++;
    state.thinking = false;
    state.hintPending = false;
    Bot.cancel();
  }

  function maybeBot() {
    var g = state.game;
    if (state.mode !== 'bot' || state.status.over || state.thinking || g.pos.side === state.human) return;
    state.thinking = true;
    var token = ++state.token, started = Date.now(), color = g.pos.side;
    renderPanel();
    Bot.ask({ fen: g.startFen, moves: g.history.map(function (h) { return h.uci; }), level: state.level, clock: clockFor(color) }, function (res) {
      // Short of time, the bot skips most of its pause.
      var pause = state.clock ? Math.min(BOT_MIN_DELAY, timeLeft(color) / 60) : BOT_MIN_DELAY;
      setTimeout(function () {
        if (token !== state.token || g !== state.game || flagFell()) return;
        state.thinking = false;
        var m = res.move && g.pos.moveFromUci(res.move);
        if (!m) { renderPanel(); return; }
        closePromo();
        state.selected = -1;
        state.view = null;
        afterMove(g.play(m), true);
      }, Math.max(0, pause - (Date.now() - started)));
    });
  }

  function askHint() {
    if (!canMove() || state.hintPending) return;
    var g = state.game, token = ++state.token;
    state.hintPending = true;
    state.hint = null;
    renderBoard();
    renderPanel();
    Bot.ask({ fen: g.startFen, moves: g.history.map(function (h) { return h.uci; }), level: 'hint', clock: clockFor(g.pos.side) }, function (res) {
      if (token !== state.token || g !== state.game) return;
      state.hintPending = false;
      var m = res.move && g.pos.moveFromUci(res.move);
      if (m) {
        state.hint = { from: m & 127, to: m >> 7 & 127 };
        toast('Try ' + g.pos.san(m));
      }
      renderBoard();
      renderPanel();
    });
  }

  // ---------------------------------------------------------------- clocks

  // The clocks start after White's first move. Only the side to move's
  // clock runs, and only while the page is on screen: time while the app
  // is hidden or closed isn't counted.
  var clockTimer = 0;
  function now() { return performance.now(); }

  function makeClock(key) {
    var tc = CLOCKS[key];
    if (!tc) return null;
    var base = tc.min * 60000;
    return { key: key, base: base, inc: tc.inc * 1000, left: [base, base], running: -1, since: 0, warned: [false, false] };
  }

  // ms left for color, counting the running clock up to now.
  function timeLeft(color) {
    var c = state.clock, t = c.left[color];
    if (c.running === color && c.since) t -= now() - c.since;
    return Math.max(0, t);
  }

  function clockFor(color) {
    return state.clock ? { left: timeLeft(color), inc: state.clock.inc } : null;
  }

  function pauseClock() {
    var c = state.clock;
    if (!c || !c.since) return;
    c.left[c.running] = timeLeft(c.running);
    c.since = 0;
    clearInterval(clockTimer);
  }

  function resumeClock() {
    var c = state.clock;
    if (!c || c.since || c.running < 0 || state.status.over || document.hidden) return;
    c.since = now();
    clearInterval(clockTimer);
    clockTimer = setInterval(tick, 100);
  }

  function stopClock() {
    if (!state.clock) return;
    pauseClock();
    state.clock.running = -1;
  }

  // After color moves: add the increment and start the other clock.
  function clockMoved(color) {
    var c = state.clock;
    if (!c) return;
    pauseClock();
    c.left[color] += c.inc;
    c.running = color ^ 1;
    resumeClock();
  }

  // Ends the game if the side to move is out of time, and says so.
  function flagFell() {
    var c = state.clock;
    if (!c || c.running < 0 || state.status.over || timeLeft(c.running) > 0) return false;
    var color = c.running;
    stopClock();
    c.left[color] = 0;
    closePromo();
    stopThinking();
    state.flagged = color;
    state.selected = -1;
    update();
    Sound.play('end');
    showOverIfNew();
    return true;
  }

  function tick() {
    if (!flagFell()) renderClocks();
  }

  function pad(n) { return (n < 10 ? '0' : '') + n; }

  function clockText(ms) {
    var tenths = Math.ceil(ms / 100);
    if (tenths < 100) return '0:0' + (tenths / 10).toFixed(1);
    var s = Math.ceil(ms / 1000), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
    return (h ? h + ':' + pad(m) : m) + ':' + pad(s % 60);
  }

  function renderClocks() {
    var c = state.clock;
    if (!c) return;
    var low = Math.min(60000, Math.max(10000, c.base / 10)), els = document.querySelectorAll('.clock');
    for (var i = 0; i < els.length; i++) {
      var el = els[i], color = +el.dataset.color, left = timeLeft(color), text = clockText(left);
      if (el.textContent !== text) el.textContent = text;
      el.classList.toggle('running', c.running === color);
      el.classList.toggle('low', left <= low);
      if (left <= low && c.running === color && !c.warned[color] && (state.mode === 'local' || color === state.human)) {
        c.warned[color] = true;
        Sound.play('low');
      }
    }
  }

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) { pauseClock(); save(); }
    else { resumeClock(); renderClocks(); }
  });
  window.addEventListener('pagehide', save);

  // ---------------------------------------------------------------- sounds

  var Sound = (function () {
    var ctx = null;
    function unlock() {
      if (ctx || !settings.sound) return;
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      try { ctx = new AC(); } catch (e) { ctx = null; }
    }
    function knock(t, dur, freq, gain) {
      var len = Math.floor(ctx.sampleRate * dur), buf = ctx.createBuffer(1, len, ctx.sampleRate), data = buf.getChannelData(0);
      for (var i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 4);
      var src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
      src.buffer = buf;
      f.type = 'bandpass';
      f.frequency.value = freq;
      f.Q.value = 1.4;
      g.gain.value = gain;
      src.connect(f);
      f.connect(g);
      g.connect(ctx.destination);
      src.start(t);
    }
    function tone(t, freq, dur, gain) {
      var o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sine';
      o.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(gain, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g);
      g.connect(ctx.destination);
      o.start(t);
      o.stop(t + dur + 0.05);
    }
    function play(kind) {
      if (!settings.sound || !ctx) return;
      if (ctx.state === 'suspended') ctx.resume();
      var t = ctx.currentTime + 0.01;
      if (kind === 'move') knock(t, 0.07, 1500, 1.2);
      else if (kind === 'capture') { knock(t, 0.1, 800, 1.6); knock(t + 0.03, 0.06, 2200, 0.6); }
      else if (kind === 'check') { knock(t, 0.07, 1500, 1.1); tone(t + 0.02, 880, 0.2, 0.07); }
      else if (kind === 'end') { tone(t, 523, 0.3, 0.07); tone(t + 0.13, 659, 0.3, 0.07); tone(t + 0.26, 784, 0.5, 0.07); }
      else if (kind === 'low') { tone(t, 988, 0.12, 0.06); tone(t + 0.18, 988, 0.12, 0.06); }
    }
    return { unlock: unlock, play: play };
  })();

  // ---------------------------------------------------------------- board

  var boardEl = $('board'), marksEl, piecesEl, arrowsEl, promoEl, hoverEl, squareEls = [];

  function buildBoard() {
    boardEl.innerHTML = '<div class="squares"></div><div class="layer marks"></div>' +
      '<div class="layer"><div class="mark hover" hidden></div></div><div class="layer pieces"></div>' +
      '<svg class="layer arrows" viewBox="0 0 8 8" aria-hidden="true"></svg><div class="promo" hidden></div>';
    var squares = boardEl.children[0];
    marksEl = boardEl.children[1];
    hoverEl = boardEl.children[2].firstChild;
    piecesEl = boardEl.children[3];
    arrowsEl = boardEl.children[4];
    promoEl = boardEl.children[5];
    for (var i = 0; i < 64; i++) {
      var d = document.createElement('div');
      d.className = 'sq ' + (((i >> 3) + (i & 7)) % 2 ? 'dark' : 'light');
      squares.appendChild(d);
      squareEls.push(d);
    }
  }

  // Screen column/row (0-7 from the top left) for a square, and back.
  function toXY(sq) {
    var f = sq & 7, r = sq >> 4;
    return state.flipped ? { x: 7 - f, y: r } : { x: f, y: 7 - r };
  }
  function fromXY(x, y) { return state.flipped ? y * 16 + 7 - x : (7 - y) * 16 + x; }
  function squareAt(e) {
    var rect = boardEl.getBoundingClientRect();
    var x = Math.floor((e.clientX - rect.left) / rect.width * 8), y = Math.floor((e.clientY - rect.top) / rect.height * 8);
    return x < 0 || x > 7 || y < 0 || y > 7 ? -1 : fromXY(x, y);
  }
  function translate(sq) {
    var p = toXY(sq);
    return 'translate(' + p.x * 100 + '%,' + p.y * 100 + '%)';
  }
  function code(p) { return (p & 8 ? 'b' : 'w') + LETTER[p & 7]; }

  function shownPly() { return state.view === null ? state.game.history.length : state.view; }
  function shownPos() { return state.view === null ? state.game.pos : new C.Position(state.game.fens[state.view]); }

  function renderCoords() {
    for (var i = 0; i < 64; i++) {
      var x = i & 7, y = i >> 3, sq = fromXY(x, y), html = '';
      if (x === 0) html += '<span class="coord rank">' + ((sq >> 4) + 1) + '</span>';
      if (y === 7) html += '<span class="coord file">' + 'abcdefgh'[sq & 7] + '</span>';
      squareEls[i].innerHTML = html;
    }
  }

  // anim: [{ from, to }] — the piece now on `to` slides in from `from`.
  function renderBoard(anim) {
    var pos = shownPos(), ply = shownPly(), live = state.view === null, html = '';
    var last = ply > 0 ? state.game.history[ply - 1] : null;
    if (last) html += mark(last.from, 'last') + mark(last.to, 'last');
    if (pos.inCheck()) html += mark(pos.kings[pos.side], 'check');
    if (live && state.selected >= 0) {
      html += mark(state.selected, 'sel');
      if (settings.legal) targets(state.selected).forEach(function (t) { html += mark(t.to, t.capture ? 'cap' : 'dot'); });
    }
    marksEl.innerHTML = html;

    piecesEl.textContent = '';
    var moving = [];
    for (var sq = 0; sq < 120; sq++) {
      if (sq & 0x88) { sq += 7; continue; }
      var p = pos.board[sq];
      if (!p) continue;
      var el = document.createElement('div');
      el.className = 'piece ' + code(p);
      el.dataset.sq = sq;
      el.style.transform = translate(sq);
      for (var k = 0; anim && k < anim.length; k++) {
        if (anim[k].to === sq) { el.style.transform = translate(anim[k].from); moving.push([el, sq]); }
      }
      piecesEl.appendChild(el);
    }
    if (moving.length) {
      void piecesEl.offsetWidth; // start the slide from the old square
      moving.forEach(function (a) { a[0].classList.add('anim'); a[0].style.transform = translate(a[1]); });
    }
    renderArrows();
  }

  function mark(sq, cls) { return '<div class="mark ' + cls + '" style="transform:' + translate(sq) + '"></div>'; }

  function renderArrows() {
    var svg = '';
    state.circles.forEach(function (sq) {
      var p = toXY(sq);
      svg += '<circle class="ring" cx="' + (p.x + 0.5) + '" cy="' + (p.y + 0.5) + '" r=".44"/>';
    });
    state.arrows.forEach(function (a) { svg += arrow(a.from, a.to, 'ann'); });
    if (state.hint && state.view === null) svg += arrow(state.hint.from, state.hint.to, 'hint');
    arrowsEl.innerHTML = svg;
  }

  function arrow(from, to, cls) {
    var a = toXY(from), b = toXY(to);
    var x1 = a.x + 0.5, y1 = a.y + 0.5, x2 = b.x + 0.5, y2 = b.y + 0.5;
    var len = Math.hypot(x2 - x1, y2 - y1), ux = (x2 - x1) / len, uy = (y2 - y1) / len, px = -uy, py = ux;
    var shaft = 0.09, head = 0.24, headLen = 0.4;
    var tx = x2 - ux * 0.08, ty = y2 - uy * 0.08, bx = tx - ux * headLen, by = ty - uy * headLen;
    var sx = x1 + ux * 0.18, sy = y1 + uy * 0.18;
    var pts = [
      [sx + px * shaft, sy + py * shaft], [bx + px * shaft, by + py * shaft], [bx + px * head, by + py * head], [tx, ty],
      [bx - px * head, by - py * head], [bx - px * shaft, by - py * shaft], [sx - px * shaft, sy - py * shaft]
    ];
    return '<polygon class="' + cls + '" points="' + pts.map(function (q) { return q[0].toFixed(3) + ',' + q[1].toFixed(3); }).join(' ') + '"/>';
  }

  function legalFrom(sq) {
    return state.game.pos.legalMoves().filter(function (m) { return (m & 127) === sq; });
  }
  function targets(sq) {
    var seen = {}, out = [];
    legalFrom(sq).forEach(function (m) {
      var to = m >> 7 & 127;
      if (seen[to]) return;
      seen[to] = true;
      out.push({ to: to, capture: !!(m & C.CAPTURE) });
    });
    return out;
  }
  function isTarget(from, to) {
    return to >= 0 && legalFrom(from).some(function (m) { return (m >> 7 & 127) === to; });
  }
  function canMove() {
    if (state.view !== null || state.thinking || state.status.over) return false;
    return state.mode === 'local' || state.game.pos.side === state.human;
  }
  function ownPiece(sq) {
    var p = sq >= 0 ? state.game.pos.board[sq] : 0;
    return p && (p >> 3) === state.game.pos.side;
  }
  function pieceEl(sq) { return piecesEl.querySelector('[data-sq="' + sq + '"]'); }
  function setHover(sq) {
    hoverEl.hidden = sq < 0;
    if (sq >= 0) hoverEl.style.transform = translate(sq);
  }

  // ------------------------------------------------------- pointer handling

  var drag = null, rightFrom = -1;

  boardEl.addEventListener('contextmenu', function (e) { e.preventDefault(); });

  boardEl.addEventListener('pointerdown', function (e) {
    Sound.unlock();
    if (e.target.closest('.promo')) return;
    var sq = squareAt(e);
    if (sq < 0) return;
    if (e.button === 2) { rightFrom = sq; return; }
    if (e.button !== 0) return;
    if (state.arrows.length || state.circles.length) { state.arrows = []; state.circles = []; renderArrows(); }
    if (state.view !== null) { goTo(null); return; }
    if (!canMove()) return;
    if (state.selected >= 0 && state.selected !== sq && isTarget(state.selected, sq)) {
      tryMove(state.selected, sq, true);
      return;
    }
    if (ownPiece(sq)) {
      var wasSelected = state.selected === sq;
      state.selected = sq;
      renderBoard();
      drag = { sq: sq, id: e.pointerId, x: e.clientX, y: e.clientY, moved: false, was: wasSelected, el: pieceEl(sq) };
      try { boardEl.setPointerCapture(e.pointerId); } catch (err) { /* not capturable */ }
      e.preventDefault();
    } else if (state.selected >= 0) {
      state.selected = -1;
      renderBoard();
    }
  });

  boardEl.addEventListener('pointermove', function (e) {
    if (!drag || e.pointerId !== drag.id) { updateCursor(e); return; }
    if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 4) return;
    drag.moved = true;
    var rect = boardEl.getBoundingClientRect(), size = rect.width / 8;
    if (drag.el) {
      drag.el.classList.add('dragging');
      drag.el.style.transform = 'translate(' + (e.clientX - rect.left - size / 2) + 'px,' + (e.clientY - rect.top - size / 2) + 'px)';
    }
    boardEl.classList.add('dragging');
    var t = squareAt(e);
    setHover(t !== drag.sq && isTarget(drag.sq, t) ? t : -1);
  });

  boardEl.addEventListener('pointerup', function (e) {
    if (e.button === 2 && rightFrom >= 0) {
      var end = squareAt(e);
      if (end >= 0) toggleAnnotation(rightFrom, end);
      rightFrom = -1;
      return;
    }
    if (!drag || e.pointerId !== drag.id) return;
    var d = drag;
    drag = null;
    setHover(-1);
    boardEl.classList.remove('dragging');
    if (d.moved) {
      var t = squareAt(e);
      if (t !== d.sq && isTarget(d.sq, t)) { tryMove(d.sq, t, false); return; }
      if (t !== d.sq) state.selected = -1;
      renderBoard();
    } else if (d.was) {
      state.selected = -1;
      renderBoard();
    }
  });

  boardEl.addEventListener('pointercancel', function () {
    if (!drag) return;
    drag = null;
    setHover(-1);
    boardEl.classList.remove('dragging');
    renderBoard();
  });

  function updateCursor(e) {
    var sq = squareAt(e), grab = false, point = false;
    if (canMove()) {
      grab = ownPiece(sq);
      point = !grab && state.selected >= 0 && isTarget(state.selected, sq);
    }
    boardEl.classList.toggle('grab', grab);
    boardEl.classList.toggle('point', point);
  }

  function toggleAnnotation(from, to) {
    var i;
    if (from === to) {
      i = state.circles.indexOf(from);
      if (i >= 0) state.circles.splice(i, 1); else state.circles.push(from);
    } else {
      for (i = 0; i < state.arrows.length; i++) if (state.arrows[i].from === from && state.arrows[i].to === to) break;
      if (i < state.arrows.length) state.arrows.splice(i, 1); else state.arrows.push({ from: from, to: to });
    }
    renderArrows();
  }

  // ---------------------------------------------------------------- moves

  function tryMove(from, to, animate) {
    var moves = legalFrom(from).filter(function (m) { return (m >> 7 & 127) === to; });
    if (!moves.length) return;
    if (moves.length > 1) { askPromotion(to, moves); return; }
    playMove(moves[0], animate);
  }

  function askPromotion(to, moves) {
    state.selected = -1;
    renderBoard();
    var color = state.game.pos.side, xy = toXY(to), down = xy.y === 0;
    promoEl.innerHTML = '';
    [C.QUEEN, C.KNIGHT, C.ROOK, C.BISHOP].forEach(function (t, i) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'promo-choice';
      b.style.transform = 'translate(' + xy.x * 100 + '%,' + (down ? i : 7 - i) * 100 + '%)';
      b.innerHTML = '<i class="pc ' + (color ? 'b' : 'w') + LETTER[t] + '"></i>';
      b.setAttribute('aria-label', 'Promote to ' + PIECE_NAMES[t]);
      b.addEventListener('click', function () {
        closePromo();
        playMove(moves.filter(function (m) { return (m >> 14 & 7) === t; })[0], true);
      });
      promoEl.appendChild(b);
    });
    promoEl.hidden = false;
    promoEl.firstChild.focus();
  }

  function closePromo() {
    if (promoEl && !promoEl.hidden) { promoEl.hidden = true; promoEl.innerHTML = ''; }
  }

  function playMove(m, animate) {
    if (flagFell() || state.status.over) return;
    var entry = state.game.play(m);
    if (!entry) return;
    stopThinking(); // drops a pending hint
    state.selected = -1;
    state.hint = null;
    state.view = null;
    afterMove(entry, animate);
  }

  function slide(entry, reverse) {
    var list = [{ from: entry.from, to: entry.to }];
    if (entry.move & C.CASTLE) {
      var right = entry.to > entry.from;
      list.push({ from: right ? entry.from + 3 : entry.from - 4, to: right ? entry.from + 1 : entry.from - 1 });
    }
    return reverse ? list.map(function (a) { return { from: a.to, to: a.from }; }) : list;
  }

  function afterMove(entry, animate) {
    clockMoved(entry.color);
    update(animate ? slide(entry) : null);
    if (state.status.over) Sound.play('end');
    else if (state.status.check) Sound.play('check');
    else Sound.play(entry.captured ? 'capture' : 'move');
    if (settings.autoFlip && state.mode === 'local' && !state.status.over) {
      var g = state.game;
      setTimeout(function () {
        if (g !== state.game || state.view !== null) return;
        var want = g.pos.side === BLACK;
        if (state.flipped !== want) { state.flipped = want; renderAll(); }
      }, 450);
    }
    showOverIfNew();
    maybeBot();
  }

  function computeStatus() {
    if (state.resigned >= 0) return { over: true, reason: 'resign', winner: state.resigned ^ 1 };
    if (state.flagged >= 0) {
      // Out of time loses, unless the other side couldn't checkmate anyway.
      var other = state.flagged ^ 1;
      return state.game.pos.canMate(other) ? { over: true, reason: 'time', winner: other } : { over: true, reason: 'timeDraw', winner: -1 };
    }
    return state.game.status();
  }

  function update(anim) {
    state.status = computeStatus();
    if (state.status.over) stopClock();
    renderBoard(anim);
    renderPanel();
    save();
  }

  function renderAll() {
    renderCoords();
    renderBoard();
    renderPanel();
  }

  function goTo(ply) {
    var len = state.game.history.length;
    if (ply !== null) {
      ply = Math.max(0, Math.min(len, ply));
      if (ply === len) ply = null;
    }
    var from = shownPly(), to = ply === null ? len : ply;
    if (from === to) return;
    var anim = null;
    if (to === from + 1) anim = slide(state.game.history[from]);
    else if (to === from - 1) anim = slide(state.game.history[to], true);
    closePromo();
    state.view = ply;
    state.selected = -1;
    renderBoard(anim);
    renderPanel();
  }

  function undo() {
    if (state.clock) return; // no takebacks in timed games
    closePromo();
    stopThinking();
    state.hint = null;
    if (state.resigned >= 0) {
      state.resigned = -1;
      state.overShown = false;
      update();
      return;
    }
    var g = state.game;
    if (state.mode === 'bot') {
      // Take back the bot's reply and your move, so it's your turn again.
      if (!g.history.some(function (h) { return h.color === state.human; })) { update(); maybeBot(); return; }
      while (g.history.length && g.undo().color !== state.human) { /* keep going */ }
    } else if (g.history.length) {
      g.undo();
    }
    state.view = null;
    state.selected = -1;
    state.overShown = false;
    update();
  }

  function flip() {
    state.flipped = !state.flipped;
    closePromo();
    renderAll();
    save();
  }

  function resign() {
    if (state.status.over) return;
    var who = state.mode === 'bot' ? state.human : state.game.pos.side;
    var name = state.mode === 'bot' ? '' : (who ? 'Black' : 'White') + ' ';
    confirmBox('Resign this game?', name ? name + 'gives up and ' + (who ? 'White' : 'Black') + ' wins.' : 'The bot wins this one.', 'Resign', function () {
      stopThinking();
      state.resigned = who;
      update();
      Sound.play('end');
      showOverIfNew();
    });
  }

  function newGame(opts) {
    closePromo();
    stopThinking();
    stopClock();
    setup = { mode: opts.mode, color: opts.color, level: opts.level, clock: CLOCKS[opts.clock] ? opts.clock : 'off' };
    state.game = new C.Game();
    state.mode = opts.mode;
    state.level = opts.level;
    state.clock = makeClock(opts.clock);
    state.flagged = -1;
    state.human = opts.mode === 'bot' ? (opts.color === 'random' ? (Math.random() < 0.5 ? WHITE : BLACK) : opts.color === 'b' ? BLACK : WHITE) : WHITE;
    state.flipped = state.mode === 'bot' && state.human === BLACK;
    state.view = null;
    state.selected = -1;
    state.resigned = -1;
    state.hint = null;
    state.arrows = [];
    state.circles = [];
    state.overShown = false;
    renderCoords();
    update();
    maybeBot();
  }

  function loadGame(g) {
    closePromo();
    stopThinking();
    stopClock();
    state.game = g;
    state.clock = null; // a loaded game is played on without clocks
    state.flagged = -1;
    state.view = null;
    state.selected = -1;
    state.resigned = -1;
    state.hint = null;
    state.arrows = [];
    state.circles = [];
    if (state.mode === 'bot') {
      state.human = g.pos.side; // you play on from the loaded position
      state.flipped = state.human === BLACK;
    }
    state.status = computeStatus();
    state.overShown = state.status.over;
    renderCoords();
    update();
  }

  // ---------------------------------------------------------------- panel

  function name(color) {
    if (state.mode === 'bot') return color === state.human ? 'You' : 'Bot';
    return color ? 'Black' : 'White';
  }

  // 'You' / 'The bot' / 'White', or lower case mid-sentence.
  function who(color, mid) {
    if (state.mode !== 'bot') return color ? 'Black' : 'White';
    var s = color === state.human ? 'You' : 'The bot';
    return mid ? s.toLowerCase() : s;
  }

  function resultText(st) {
    var why = REASONS[st.reason] || '';
    if (st.reason === 'timeDraw') {
      return { title: 'Draw', detail: who(state.flagged) + ' ran out of time, but ' + who(state.flagged ^ 1, true) + ' can\'t checkmate with what\'s left.' };
    }
    if (st.winner < 0) return { title: 'Draw', detail: why };
    var loser = st.winner ^ 1, how;
    if (st.reason === 'resign') how = who(loser) + ' resigned.';
    else if (st.reason === 'time') how = who(loser) + ' ran out of time.';
    else how = 'Won ' + why + '.';
    if (state.mode === 'bot') return { title: st.winner === state.human ? 'You win!' : 'The bot wins', detail: how };
    return { title: (st.winner ? 'Black' : 'White') + ' wins', detail: how };
  }

  function renderPanel() {
    renderStatus();
    renderPlayers();
    renderMoves();
    renderButtons();
  }

  function renderStatus() {
    var st = state.status, pos = state.game.pos, title, detail = '';
    var tc = state.clock ? ' · ' + CLOCKS[state.clock.key].name : '';
    if (st.over) {
      var r = resultText(st);
      title = r.title;
      detail = r.detail;
    } else if (state.mode === 'bot') {
      if (state.thinking) title = 'Bot is thinking…';
      else title = st.check ? 'Check! Your move' : 'Your move';
      detail = 'You play ' + (state.human ? 'Black' : 'White') + ' · Level ' + state.level + ' ' + E.LEVELS[state.level].name + tc;
    } else {
      title = (pos.side ? 'Black' : 'White') + ' to move' + (st.check ? ' — check!' : '');
      detail = 'Two players on this device' + tc;
    }
    if (state.view !== null) {
      detail = state.view === 0 ? 'Viewing the starting position' : 'Viewing after ' + moveLabel(state.view - 1);
      detail += ' · click the board to go back';
    }
    $('statusTitle').textContent = title;
    $('statusDetail').textContent = detail;
    $('status').classList.toggle('over', !!st.over);
  }

  function moveLabel(i) {
    var h = state.game.history[i], n = moveNumber(i);
    return n + (h.color === WHITE ? '. ' : '… ') + h.san;
  }

  function moveNumber(i) {
    var parts = state.game.startFen.split(' '), startBlack = parts[1] === 'b', full = +parts[5] || 1;
    return full + Math.floor((i + (startBlack ? 1 : 0)) / 2);
  }

  function renderPlayers() {
    var pos = shownPos(), counts = [[0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0]];
    for (var sq = 0; sq < 120; sq++) {
      if (sq & 0x88) { sq += 7; continue; }
      var p = pos.board[sq];
      if (p) counts[p >> 3][p & 7]++;
    }
    var bottom = state.flipped ? BLACK : WHITE;
    fillPlayer($('playerBottom'), bottom, counts);
    fillPlayer($('playerTop'), bottom ^ 1, counts);
    renderClocks();
  }

  function fillPlayer(el, color, counts) {
    var isBot = state.mode === 'bot' && color !== state.human;
    var sub = state.mode === 'bot' ? (isBot ? 'Level ' + state.level + ' · ' + E.LEVELS[state.level].name : (color ? 'Black' : 'White')) : '';
    var caps = '', them = color ^ 1, score = 0;
    [C.QUEEN, C.ROOK, C.BISHOP, C.KNIGHT, C.PAWN].forEach(function (t) {
      var n = Math.max(0, START_COUNT[t] - counts[them][t]);
      if (!n) return;
      caps += '<span class="group">';
      for (var i = 0; i < n; i++) caps += '<i class="pc ' + (them ? 'b' : 'w') + LETTER[t] + '"></i>';
      caps += '</span>';
    });
    for (var t = 1; t <= 5; t++) score += POINTS[t] * (counts[color][t] - counts[them][t]);
    if (score > 0) caps += '<span class="adv">+' + score + '</span>';
    var active = !state.status.over && state.view === null && state.game.pos.side === color;
    var tag = '';
    if (isBot && state.thinking) tag = '<span class="tag">Thinking <span class="dots"><i></i><i></i><i></i></span></span>';
    else if (state.status.over && state.status.winner === color) tag = '<span class="tag">Winner</span>';
    el.className = 'player' + (active ? ' active' : '');
    el.innerHTML = '<span class="avatar"><i class="pc ' + (color ? 'bK' : 'wK') + '"></i></span>' +
      '<span class="who"><span class="name">' + name(color) + '</span>' + (sub ? '<span class="sub">' + sub + '</span>' : '') + '</span>' +
      '<span class="captures" aria-label="Captured pieces">' + caps + '</span>' + tag +
      (state.clock ? '<span class="clock" role="timer" data-color="' + color + '"></span>' : '');
  }

  function renderMoves() {
    var el = $('moves'), h = state.game.history, cur = shownPly();
    if (!h.length) {
      var msg = state.mode === 'bot' && state.human === BLACK && !state.status.over ? 'The bot moves first.' :
        'Drag a piece, or tap it and then tap where it should go.';
      if (state.clock && !state.status.over) msg += ' The clocks start after White\'s first move.';
      el.innerHTML = '<p class="moves-empty">' + msg + '</p>';
      return;
    }
    var startBlack = state.game.startFen.split(' ')[1] === 'b', html = '', i = 0;
    function cell(k) {
      return '<button type="button" class="mv' + (k + 1 === cur ? ' current' : '') + '" data-ply="' + (k + 1) + '">' + h[k].san + '</button>';
    }
    if (startBlack) {
      html += '<div class="move-row"><span class="move-num">' + moveNumber(0) + '.</span><span class="mv-empty">…</span>' + cell(0) + '</div>';
      i = 1;
    }
    for (; i < h.length; i += 2) {
      html += '<div class="move-row"><span class="move-num">' + moveNumber(i) + '.</span>' + cell(i) + (i + 1 < h.length ? cell(i + 1) : '<span></span>') + '</div>';
    }
    el.innerHTML = html;
    var c = el.querySelector('.mv.current');
    if (c) {
      var top = c.offsetTop - el.offsetTop, bottom = top + c.offsetHeight;
      if (top < el.scrollTop) el.scrollTop = top - 8;
      else if (bottom > el.scrollTop + el.clientHeight) el.scrollTop = bottom - el.clientHeight + 8;
    }
  }

  function renderButtons() {
    var g = state.game, ply = shownPly(), len = g.history.length;
    $('navFirst').disabled = $('navPrev').disabled = ply === 0;
    $('navNext').disabled = $('navLast').disabled = state.view === null;
    var canUndo = !state.clock && (state.resigned >= 0 || (state.mode === 'bot' ? g.history.some(function (h) { return h.color === state.human; }) : len > 0));
    $('undoBtn').disabled = !canUndo;
    $('undoBtn').title = state.clock ? 'No takebacks in timed games' : '';
    $('hintBtn').disabled = !canMove() && !state.hintPending;
    $('hintBtn').classList.toggle('busy', state.hintPending);
    $('hintLabel').textContent = state.hintPending ? 'Thinking' : 'Hint';
    $('resignBtn').disabled = state.status.over;
  }

  $('moves').addEventListener('click', function (e) {
    var b = e.target.closest('.mv');
    if (b) goTo(+b.dataset.ply);
  });
  $('navFirst').onclick = function () { goTo(0); };
  $('navPrev').onclick = function () { goTo(shownPly() - 1); };
  $('navNext').onclick = function () { goTo(shownPly() + 1); };
  $('navLast').onclick = function () { goTo(null); };
  $('undoBtn').onclick = undo;
  $('hintBtn').onclick = askHint;
  $('flipBtn').onclick = flip;
  $('resignBtn').onclick = resign;
  $('pgnBtn').onclick = openPgn;
  $('newBtn').onclick = openNewGame;
  $('settingsBtn').onclick = openSettings;

  document.addEventListener('keydown', function (e) {
    Sound.unlock();
    if (e.altKey || e.ctrlKey || e.metaKey || document.querySelector('dialog[open]')) return;
    if (e.target.closest('input, textarea, select')) return;
    if (e.key === 'ArrowLeft') goTo(shownPly() - 1);
    else if (e.key === 'ArrowRight') goTo(shownPly() + 1);
    else if (e.key === 'Home') goTo(0);
    else if (e.key === 'End') goTo(null);
    else if (e.key === 'f' || e.key === 'F') flip();
    else if (e.key === 'Escape') { closePromo(); if (state.selected >= 0) { state.selected = -1; renderBoard(); } }
    else return;
    e.preventDefault();
  });

  // ---------------------------------------------------------------- dialogs

  function openNewGame() {
    var dlg = $('newDialog'), f = dlg.querySelector('form');
    f.mode.value = setup.mode;
    f.color.value = setup.color;
    f.level.value = String(setup.level);
    f.clock.value = setup.clock;
    syncNewDialog();
    dlg.returnValue = ''; // Escape keeps the old value otherwise
    dlg.showModal();
  }

  function syncNewDialog() {
    var f = $('newDialog').querySelector('form'), level = +f.level.value || 3;
    $('newDialog').dataset.mode = f.mode.value;
    $('levelDesc').innerHTML = '<b>' + E.LEVELS[level].name + '.</b> ' + LEVEL_TEXT[level];
    var tc = CLOCKS[f.clock.value];
    $('clockDesc').innerHTML = !tc ? '<b>No clock.</b> Take as long as you like.' :
      tc.inc ? '<b>A full tournament round.</b> ' + tc.min + ' minutes each, plus ' + tc.inc + ' seconds for every move. No takebacks.' :
      '<b>Blitz.</b> ' + tc.min + ' minutes each for the whole game. Run out of time and you lose; no takebacks.';
  }

  (function buildNewDialog() {
    var html = '';
    for (var i = 1; i < E.LEVELS.length; i++) {
      html += '<label title="' + E.LEVELS[i].name + '"><input type="radio" name="level" value="' + i + '"><span>' + i + '</span></label>';
    }
    $('levelPicker').innerHTML = html;
    var dlg = $('newDialog');
    dlg.querySelector('form').addEventListener('change', syncNewDialog);
    dlg.addEventListener('close', function () {
      if (dlg.returnValue !== 'start') return;
      var f = dlg.querySelector('form');
      newGame({ mode: f.mode.value === 'local' ? 'local' : 'bot', color: f.color.value, level: +f.level.value || 3, clock: f.clock.value });
    });
  })();

  function openSettings() {
    var f = $('settingsDialog').querySelector('form');
    f.board.value = settings.board;
    f.theme.value = settings.theme;
    ['legal', 'coords', 'sound', 'autoFlip'].forEach(function (k) { f[k].checked = settings[k]; });
    $('settingsDialog').showModal();
  }

  (function buildSettings() {
    $('boardPicker').innerHTML = BOARDS.map(function (b) {
      return '<label><input type="radio" name="board" value="' + b[0] + '"><span><span class="chip" style="background:' +
        'linear-gradient(90deg,' + b[2] + ' 50%,' + b[3] + ' 50%) top/100% 50% no-repeat,linear-gradient(90deg,' + b[3] + ' 50%,' + b[2] + ' 50%) bottom/100% 50% no-repeat">' +
        '</span>' + b[1] + '</span></label>';
    }).join('');
    $('settingsDialog').querySelector('form').addEventListener('change', function (e) {
      var f = e.currentTarget, before = settings.autoFlip;
      settings.board = f.board.value;
      settings.theme = f.theme.value;
      ['legal', 'coords', 'sound', 'autoFlip'].forEach(function (k) { settings[k] = f[k].checked; });
      if (settings.sound) Sound.unlock();
      applySettings();
      if (settings.autoFlip && !before && state.mode === 'local') state.flipped = state.game.pos.side === BLACK;
      renderAll();
      save();
    });
  })();

  function applySettings() {
    var root = document.documentElement;
    root.dataset.board = settings.board;
    if (settings.theme === 'system') delete root.dataset.theme;
    else root.dataset.theme = settings.theme;
    boardEl.classList.toggle('no-coords', !settings.coords);
  }

  function confirmBox(title, text, ok, onOk) {
    var dlg = $('confirmDialog');
    $('confirmTitle').textContent = title;
    $('confirmText').textContent = text;
    $('confirmOk').textContent = ok;
    dlg.onclose = function () { if (dlg.returnValue === 'ok') onOk(); };
    dlg.returnValue = '';
    dlg.showModal();
  }

  function showOverIfNew() {
    if (!state.status.over || state.overShown) return;
    state.overShown = true;
    var g = state.game;
    setTimeout(function show() {
      if (g !== state.game || !state.status.over) return;
      // A game can end on time with another dialog open: wait for it.
      var open = document.querySelector('dialog[open]');
      if (open) { open.addEventListener('close', function () { setTimeout(show, 100); }, { once: true }); return; }
      var r = resultText(state.status), w = state.status.winner;
      $('overTitle').textContent = r.title;
      $('overDetail').textContent = r.detail;
      $('overIcon').className = 'pc ' + (w < 0 ? 'half' : w ? 'bK' : 'wK');
      $('overDialog').returnValue = '';
      $('overDialog').showModal();
    }, 600);
  }

  $('overDialog').addEventListener('close', function () {
    var v = $('overDialog').returnValue;
    if (v === 'rematch') {
      var again = setup.mode === state.mode ? setup : { mode: state.mode, color: state.human ? 'b' : 'w', level: state.level };
      newGame({ mode: again.mode, color: again.color, level: again.level, clock: state.clock ? state.clock.key : 'off' });
    }
    else if (v === 'new') openNewGame();
  });

  // ------------------------------------------------------------ PGN / FEN

  function today(sep) {
    var d = new Date();
    return [d.getFullYear(), ('0' + (d.getMonth() + 1)).slice(-2), ('0' + d.getDate()).slice(-2)].join(sep);
  }

  function pgnText() {
    var st = state.status, result = !st.over ? '*' : st.winner < 0 ? '1/2-1/2' : st.winner === WHITE ? '1-0' : '0-1';
    var bot = 'Offline Chess bot (level ' + state.level + ')';
    var tags = {
      Event: 'Casual game', Site: 'Offline Chess', Date: today('.'),
      White: state.mode === 'bot' ? (state.human === WHITE ? 'You' : bot) : 'White',
      Black: state.mode === 'bot' ? (state.human === BLACK ? 'You' : bot) : 'Black'
    };
    var c = state.clock;
    if (c) tags.TimeControl = c.base / 1000 + (c.inc ? '+' + c.inc / 1000 : '');
    if (st.over && (st.reason === 'time' || st.reason === 'timeDraw')) tags.Termination = 'time forfeit';
    else if (st.over && (st.reason === 'resign' || st.winner < 0)) tags.Termination = REASONS[st.reason].replace(/^by /, '');
    return state.game.pgn(tags, result);
  }

  function openPgn() {
    $('pgnOut').value = pgnText();
    $('fenOut').value = shownPos().fen();
    $('pgnError').textContent = '';
    $('pgnDialog').showModal();
  }

  function copy(text, what) {
    function done() { toast(what + ' copied'); }
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(done, fallback);
    } else fallback();
    function fallback() {
      var t = document.createElement('textarea');
      t.value = text;
      $('pgnDialog').appendChild(t);
      t.select();
      try { document.execCommand('copy'); done(); } catch (e) { toast('Couldn\'t copy. Select the text and copy it yourself.'); }
      t.remove();
    }
  }

  $('copyPgn').onclick = function () { copy($('pgnOut').value, 'PGN'); };
  $('copyFen').onclick = function () { copy($('fenOut').value, 'FEN'); };
  $('downloadPgn').onclick = function () {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([pgnText()], { type: 'application/x-chess-pgn' }));
    a.download = 'chess-' + today('-') + '.pgn';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  };
  $('pgnFile').onchange = function () {
    var file = this.files[0];
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () { $('pgnIn').value = String(reader.result); $('pgnError').textContent = ''; };
    reader.readAsText(file);
    this.value = '';
  };
  $('loadPgn').onclick = function () {
    var text = $('pgnIn').value.trim(), g;
    if (!text) { $('pgnError').textContent = 'Paste a PGN or FEN first.'; return; }
    try {
      g = /^[pnbrqkPNBRQK1-8]+(\/[pnbrqkPNBRQK1-8]+){7}(\s|$)/.test(text) ? new C.Game(text) : C.Game.fromPgn(text);
    } catch (e) {
      $('pgnError').textContent = e.message;
      return;
    }
    $('pgnDialog').close();
    loadGame(g);
    var side = g.pos.side ? 'Black' : 'White';
    toast(state.status.over ? 'Game loaded' : state.mode === 'bot' ? 'Loaded. You play ' + side + ' from here.' : 'Loaded. ' + side + ' to move.');
  };

  function toast(msg) {
    var t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toast.timer);
    toast.timer = setTimeout(function () { t.classList.remove('show'); }, 2400);
  }

  // ---------------------------------------------------------------- saving

  function save() {
    var g = state.game, c = state.clock;
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({
        settings: settings, setup: setup,
        game: {
          mode: state.mode, human: state.human, level: state.level, flipped: state.flipped, resigned: state.resigned,
          fen: g.startFen, moves: g.history.map(function (h) { return h.uci; }), flagged: state.flagged,
          clock: c && { key: c.key, left: [timeLeft(WHITE), timeLeft(BLACK)], running: c.running, warned: c.warned }
        }
      }));
    } catch (e) { /* private mode or storage full: the game just isn't kept */ }
  }

  function restore() {
    var data = null;
    try { data = JSON.parse(localStorage.getItem(STORE_KEY) || 'null'); } catch (e) { data = null; }
    if (!data) return false;
    var s = data.settings || {};
    Object.keys(settings).forEach(function (k) { if (typeof s[k] === typeof settings[k]) settings[k] = s[k]; });
    if (!BOARDS.some(function (b) { return b[0] === settings.board; })) settings.board = 'walnut';
    var u = data.setup || {};
    setup = {
      mode: u.mode === 'local' ? 'local' : 'bot',
      color: ['w', 'b', 'random'].indexOf(u.color) >= 0 ? u.color : 'w',
      level: u.level >= 1 && u.level <= 6 ? u.level : 3,
      clock: CLOCKS[u.clock] ? u.clock : 'off'
    };
    var saved = data.game;
    if (!saved) return true;
    try {
      var g = new C.Game(saved.fen);
      (saved.moves || []).forEach(function (u2) {
        var m = g.pos.moveFromUci(u2);
        if (!m) throw new Error('bad move');
        g.play(m);
      });
      state.game = g;
      state.mode = saved.mode === 'local' ? 'local' : 'bot';
      state.human = saved.human === BLACK ? BLACK : WHITE;
      state.level = saved.level >= 1 && saved.level <= 6 ? saved.level : 3;
      state.flipped = !!saved.flipped;
      state.resigned = saved.resigned === WHITE || saved.resigned === BLACK ? saved.resigned : -1;
      var sc = saved.clock, c = sc && makeClock(sc.key);
      if (c) {
        c.left = [0, 1].map(function (i) { var t = +(sc.left || [])[i]; return isFinite(t) && t >= 0 ? t : c.base; });
        c.running = sc.running === WHITE || sc.running === BLACK ? sc.running : -1;
        c.warned = [0, 1].map(function (i) { return !!(sc.warned || [])[i]; });
      }
      state.clock = c;
      state.flagged = c && (saved.flagged === WHITE || saved.flagged === BLACK) ? saved.flagged : -1;
    } catch (e) { /* a damaged save: start fresh */ }
    return true;
  }

  // ------------------------------------------------------- install, offline

  var installEvent = null;
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    installEvent = e;
    $('installBtn').hidden = false;
  });
  window.addEventListener('appinstalled', function () { $('installBtn').hidden = true; });
  $('installBtn').onclick = function () {
    if (!installEvent) return;
    installEvent.prompt();
    installEvent = null;
    $('installBtn').hidden = true;
  };
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    window.addEventListener('load', function () { navigator.serviceWorker.register('sw.js').catch(function () {}); });
  }

  // ---------------------------------------------------------------- start

  Pieces.install();
  buildBoard();
  var returning = restore();
  applySettings();
  state.status = computeStatus();
  state.overShown = state.status.over;
  if (state.status.over) stopClock();
  renderAll();
  resumeClock();
  if (!returning) { save(); openNewGame(); }
  else maybeBot();

  // For the browser tests.
  window.__chess = { state: state, C: C, E: E, Bot: Bot };
})();
