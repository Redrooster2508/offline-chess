// Bot tests: node tests/engine.test.js
'use strict';
var assert = require('assert');
var vm = require('vm');
var ChessModule = require('../js/chess.js');
var EngineFile = require('../js/engine.js');
var C = ChessModule();
var E = EngineFile.EngineModule(C);

var failures = 0, passes = 0;
function test(name, fn) {
  try { fn(); passes++; console.log('  ok   ' + name); }
  catch (e) { failures++; console.log('  FAIL ' + name + '\n       ' + (e && e.message)); }
}

// Strip the randomness out of noise and blunders while checking judgement.
function steady(fn) {
  var real = Math.random;
  Math.random = function () { return 0.5; };
  try { return fn(); } finally { Math.random = real; }
}
function think(fen, level, moves) {
  return E.think(new E.Engine(16), { fen: fen, moves: moves || [], level: level });
}

console.log('judgement');
test('finds mate in one at every level from 3 up', function () {
  ['6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1', 'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5Q2/PPPP1PPP/RNB1K1NR w KQkq - 4 4'].forEach(function (fen) {
    var want = fen[0] === '6' ? 'a1a8' : 'f3f7';
    for (var level = 3; level <= 6; level++) assert.strictEqual(steady(function () { return think(fen, level).move; }), want, 'level ' + level + ' ' + fen);
  });
});
test('finds mate in two', function () {
  // A zugzwang: only Ra6 works, since it also stops the a-pawn from moving.
  var res = think('kbK5/pp6/1P6/8/8/8/8/R7 w - - 0 1', 5);
  assert.strictEqual(res.move, 'a1a6');
  assert.strictEqual(res.score, E.MATE - 3);
  res = think('r2qkb1r/pp2nppp/3p4/2pNN1B1/2BnP3/3P4/PPP2PPP/R2bK2R w KQkq - 1 1', 5);
  assert.strictEqual(res.move, 'd5f6');
  assert.strictEqual(res.score, E.MATE - 3);
});
test('saves an attacked queen', function () {
  var fen = 'r1bqkbnr/pppp1ppp/2n5/8/3Q4/8/PPP1PPPP/RNB1KBNR w KQkq - 1 3';
  for (var level = 3; level <= 6; level++) {
    var mv = steady(function () { return think(fen, level).move; });
    assert.strictEqual(mv.slice(0, 2), 'd4', 'level ' + level + ' played ' + mv);
  }
});
test('takes a free queen from level 2 up', function () {
  var fen = 'rnb1kbnr/pppp1ppp/8/4p3/4P2q/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3';
  for (var level = 2; level <= 6; level++) {
    assert.strictEqual(steady(function () { return think(fen, level).move; }), 'f3h4', 'level ' + level);
  }
});
test('beginner often leaves its queen hanging; casual rarely does', function () {
  var fen = 'r1bqkbnr/pppp1ppp/2n5/8/3Q4/8/PPP1PPPP/RNB1KBNR w KQkq - 1 3', hung = [0, 0, 0];
  function queenHangs(uci) {
    var pos = new C.Position(fen);
    pos.make(pos.moveFromUci(uci));
    var q = -1;
    for (var sq = 0; sq < 120; sq++) if (!(sq & 0x88) && pos.board[sq] === C.QUEEN) q = sq;
    return q < 0 || pos.legalMoves().some(function (m) { return (m >> 7 & 127) === q; });
  }
  for (var i = 0; i < 60; i++) {
    for (var level = 1; level <= 2; level++) if (queenHangs(think(fen, level).move)) hung[level]++;
  }
  console.log('       queen left en prise out of 60: beginner ' + hung[1] + ', casual ' + hung[2]);
  assert.ok(hung[1] >= 15 && hung[2] <= 12, hung.join(' '));
});
test('wins with king and queen against a bare king', function () {
  var g = new C.Game('8/8/8/4k3/8/8/8/KQ6 w - - 0 1'), white = new E.Engine(18), black = new E.Engine(16);
  while (!g.status().over && g.history.length < 60) {
    var res = (g.pos.side ? black : white).search(g.pos, { time: g.pos.side ? 60 : 250 });
    g.play(res.move);
  }
  assert.strictEqual(g.status().reason, 'checkmate', 'after ' + g.history.length + ' plies: ' + g.pos.fen());
  console.log('       mated in ' + Math.ceil(g.history.length / 2) + ' moves');
});
test('wins with king and rook against a bare king', function () {
  var g = new C.Game('8/8/3k4/8/8/8/8/R3K3 w - - 0 1'), white = new E.Engine(18), black = new E.Engine(16);
  while (!g.status().over && g.history.length < 100) {
    var res = (g.pos.side ? black : white).search(g.pos, { time: g.pos.side ? 60 : 300 });
    g.play(res.move);
  }
  assert.strictEqual(g.status().reason, 'checkmate', 'after ' + g.history.length + ' plies: ' + g.pos.fen());
  console.log('       mated in ' + Math.ceil(g.history.length / 2) + ' moves');
});
test('avoids a repetition draw when winning', function () {
  // White is a queen up, and Qd1 now would repeat the position a third time.
  var g = new C.Game('6k1/5ppp/8/8/8/8/5PPP/3Q2K1 b - - 0 1');
  'Kh8 Qd2 Kg8 Qd1 Kh8 Qd2 Kg8'.split(' ').forEach(function (s) { g.play(g.pos.moveFromSan(s)); });
  var res = E.think(new E.Engine(16), { fen: g.startFen, moves: g.history.map(function (h) { return h.uci; }), level: 5 });
  assert.notStrictEqual(res.move, 'd2d1');
  g.play(g.pos.moveFromUci(res.move));
  assert.notStrictEqual(g.status().reason, 'repetition');
});

console.log('mechanics');
test('search leaves the position as it found it', function () {
  var pos = new C.Position('r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1');
  var fen = pos.fen(), lo = pos.lo, hi = pos.hi;
  new E.Engine(16).search(pos, { time: 300 });
  assert.strictEqual(pos.fen(), fen);
  assert.ok(pos.lo === lo && pos.hi === hi);
});
test('every level returns a legal move, and how long each takes', function () {
  var fens = [C.START_FEN, 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1',
    'r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10'];
  for (var level = 1; level <= 6; level++) {
    var times = [];
    fens.forEach(function (fen) {
      var t = Date.now(), res = think(fen, level, []);
      times.push(Date.now() - t);
      assert.ok(new C.Position(fen).moveFromUci(res.move), 'level ' + level + ' gave ' + res.move);
    });
    console.log('       level ' + level + ' (' + E.LEVELS[level].name + '): ' + times.join(', ') + ' ms');
  }
});
test('on a clock, every level keeps to its share of the time', function () {
  var fen = 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', times = [];
  for (var level = 1; level <= 6; level++) {
    var engine = new E.Engine(16), t = Date.now();
    var res = E.think(engine, { fen: fen, moves: [], level: level, clock: { left: 2000, inc: 0 } });
    times.push(Date.now() - t);
    assert.ok(new C.Position(fen).moveFromUci(res.move), 'level ' + level + ' gave ' + res.move);
  }
  console.log('       with 2 s left (a 50 ms share), levels 1-6: ' + times.join(', ') + ' ms');
  assert.ok(Math.max.apply(null, times) < 150, times.join(', '));
  // Blitz 2 min with the page's pause after each move: still time left after 100 moves.
  var left = 120000;
  for (var i = 0; i < 100; i++) left -= E.moveTime(left, 0) + Math.min(450, left / 60);
  assert.ok(left > 1000, 'left ' + left);
  assert.strictEqual(E.moveTime(120000, 0), 3000);
  assert.strictEqual(E.moveTime(1000, 30000), 200); // never more than a fifth of what's left
});
test('speed', function () {
  var engine = new E.Engine(), pos = new C.Position('r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10');
  var res = engine.search(pos, { time: 2000 });
  console.log('       middlegame, 2 s: depth ' + res.depth + ', ' + Math.round(res.nodes / res.time) + 'k nodes/s, pv ' + res.pv.map(C.uci).join(' '));
  assert.ok(res.depth >= 6, 'depth ' + res.depth);
});
test('opening book lines are all legal', function () {
  E.BOOK.forEach(function (line) {
    var g = new C.Game();
    line.forEach(function (u) {
      var m = g.pos.moveFromUci(u);
      assert.ok(m, u + ' in ' + line.join(' '));
      g.play(m);
    });
  });
});
test('book only from the standard start, and not at the low levels', function () {
  assert.ok(think(C.START_FEN, 5).book);
  assert.ok(!think(C.START_FEN, 1).book);
  assert.ok(!think('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR b KQkq - 0 1', 5).book);
});
test('no move when the game is over', function () {
  assert.strictEqual(think('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1', 5).move, null);
});
test('worker source runs on its own', function () {
  var source = [ChessModule, EngineFile.EngineModule, EngineFile.EngineWorkerMain].map(String).join('\n\n') + '\nEngineWorkerMain(self);';
  var sent = null, self = { postMessage: function (m) { sent = m; } };
  vm.runInNewContext(source, { self: self, Date: Date, Math: Math });
  self.onmessage({ data: { id: 7, fen: C.START_FEN, moves: ['e2e4'], level: 4 } });
  assert.strictEqual(sent.id, 7);
  assert.ok(/^[a-h][1-8][a-h][1-8]/.test(sent.move), JSON.stringify(sent));
});

console.log('\n' + passes + ' passed, ' + failures + ' failed');
process.exit(failures ? 1 : 0);
