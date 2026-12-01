// Rules tests: node tests/rules.test.js
// Perft counts are the published reference numbers for each position.
'use strict';
var assert = require('assert');
var C = require('../js/chess.js')();

var failures = 0, passes = 0;
function test(name, fn) {
  try { fn(); passes++; console.log('  ok   ' + name); }
  catch (e) { failures++; console.log('  FAIL ' + name + '\n       ' + (e && e.message)); }
}

function perft(pos, depth) {
  if (depth === 0) return 1;
  var moves = new Int32Array(C.MAX_MOVES), n = pos.generate(moves, false), total = 0;
  for (var i = 0; i < n; i++) {
    if (!pos.make(moves[i])) continue;
    total += depth === 1 ? 1 : perft(pos, depth - 1);
    pos.unmake();
  }
  return total;
}

var PERFT = [
  ['start', C.START_FEN, [20, 400, 8902, 197281, 4865609]],
  ['kiwipete', 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', [48, 2039, 97862, 4085603]],
  ['position 3', '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', [14, 191, 2812, 43238, 674624]],
  ['position 4', 'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1', [6, 264, 9467, 422333]],
  ['position 4 mirrored', 'r2q1rk1/pP1p2pp/Q4n2/bbp1p3/Np6/1B3NBn/pPPP1PPP/R3K2R b KQ - 0 1', [6, 264, 9467, 422333]],
  ['position 5', 'rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', [44, 1486, 62379, 2103487]],
  ['position 6', 'r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10', [46, 2079, 89890, 3894594]]
];

console.log('perft');
PERFT.forEach(function (row) {
  test(row[0] + ' to depth ' + row[2].length, function () {
    var pos = new C.Position(row[1]);
    var before = pos.fen(), lo = pos.lo, hi = pos.hi;
    row[2].forEach(function (want, i) {
      assert.strictEqual(perft(pos, i + 1), want, 'depth ' + (i + 1));
    });
    assert.strictEqual(pos.fen(), before, 'board restored after unmake');
    assert.ok(pos.lo === lo && pos.hi === hi, 'hash restored after unmake');
  });
});

test('incremental hash matches a fresh hash after a game', function () {
  var g = C.Game.fromPgn('1. e4 d5 2. exd5 c5 3. dxc6 Nxc6 4. Nf3 Bg4 5. Be2 Qd7 6. O-O O-O-O 7. d4 e5 8. d5 Nb4 9. c4 e4 10. a3 exf3');
  var fresh = new C.Position(g.pos.fen());
  assert.strictEqual(g.pos.lo, fresh.lo);
  assert.strictEqual(g.pos.hi, fresh.hi);
});

console.log('FEN');
test('round trip', function () {
  PERFT.forEach(function (row) { assert.strictEqual(new C.Position(row[1]).fen(), row[1]); });
});
test('en passant square kept only when a capture is possible', function () {
  var g = new C.Game();
  g.play(g.pos.moveFromSan('e4'));
  assert.strictEqual(g.pos.fen().split(' ')[3], '-');
  g = new C.Game('rnbqkbnr/ppp1pppp/8/8/3pP3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 1');
  g.play(g.pos.moveFromSan('c4'));
  assert.strictEqual(g.pos.fen().split(' ')[3], 'c3');
});
test('rejects broken positions', function () {
  ['', '8/8/8/8/8/8/8/8 w - - 0 1', 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP w KQkq - 0 1',
    'rnbqkbnr/pppppppp/9/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 'xnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    'k6R/8/8/8/8/8/8/K7 w - - 0 1', 'P3k3/8/8/8/8/8/8/4K3 w - - 0 1'].forEach(function (fen) {
    assert.throws(function () { new C.Position().load(fen); }, fen);
  });
});
test('drops castling rights the pieces can\'t back up', function () {
  assert.strictEqual(new C.Position('r3k3/8/8/8/8/8/8/4K2R w KQkq - 0 1').fen().split(' ')[2], 'Kq');
});

console.log('SAN');
function sans(fen) {
  var pos = new C.Position(fen), legal = pos.legalMoves();
  return legal.map(function (m) { return pos.san(m, legal); }).sort();
}
test('file, rank and full disambiguation', function () {
  var s = sans('7k/8/8/8/8/8/8/N1N4K w - - 0 1');
  assert.ok(s.indexOf('Nab3') >= 0 && s.indexOf('Ncb3') >= 0 && s.indexOf('Nd3') >= 0, s.join(' '));
  s = sans('7k/8/8/R7/8/8/8/R6K w - - 0 1');
  assert.ok(s.indexOf('R5a3') >= 0 && s.indexOf('R1a3') >= 0, s.join(' '));
  s = sans('k7/8/8/8/8/2Q1Q3/8/2Q4K w - - 0 1');
  assert.ok(s.indexOf('Qc3d2') >= 0, s.join(' '));
});
test('pinned piece needs no disambiguation', function () {
  // Knights on c3 and g1 both reach e2, but c3 is pinned by the bishop on a5.
  var s = sans('4k3/8/8/b7/8/2N5/8/4K1N1 w - - 0 1');
  assert.ok(s.indexOf('Ne2') >= 0 && s.indexOf('Nge2') < 0, s.join(' '));
});
test('castling, promotion, check and mate', function () {
  var s = sans('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
  assert.ok(s.indexOf('O-O') >= 0 && s.indexOf('O-O-O') >= 0);
  s = sans('3r3k/4P3/8/8/8/8/8/K7 w - - 0 1');
  ['e8=Q+', 'e8=R+', 'e8=N', 'e8=B', 'exd8=Q+', 'exd8=N'].forEach(function (x) { assert.ok(s.indexOf(x) >= 0, x + ' in ' + s.join(' ')); });
  s = sans('6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1');
  assert.ok(s.indexOf('Ra8#') >= 0, s.join(' '));
});
test('en passant capture', function () {
  var s = sans('4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1');
  assert.ok(s.indexOf('exd6') >= 0, s.join(' '));
});
test('reads loose SAN', function () {
  var pos = new C.Position();
  ['e4', 'Pe4', 'e2e4', 'e2-e4'].forEach(function (x) { assert.ok(pos.moveFromSan(x), x); });
  assert.ok(pos.moveFromSan('Ngf3'));
  assert.strictEqual(pos.moveFromSan('e5'), 0);
  pos = new C.Position('3r3k/4P3/8/8/8/8/8/K7 w - - 0 1');
  assert.strictEqual(C.uci(pos.moveFromSan('e8Q')), 'e7e8q');
  assert.strictEqual(C.uci(pos.moveFromSan('exd8=n')), 'e7d8n');
  pos = new C.Position('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
  assert.strictEqual(C.uci(pos.moveFromSan('0-0-0')), 'e1c1');
});

console.log('game end');
test('checkmate', function () {
  var g = C.Game.fromPgn('1. f3 e5 2. g4 Qh4#');
  assert.deepStrictEqual(g.status(), { over: true, reason: 'checkmate', winner: C.BLACK });
});
test('stalemate', function () {
  var st = new C.Position('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1').status();
  assert.strictEqual(st.reason, 'stalemate');
});
test('insufficient material', function () {
  ['8/8/4k3/8/8/4K3/8/8 w - - 0 1', '8/8/4k3/8/8/4KN2/8/8 w - - 0 1', '8/8/4k3/8/8/4KB2/8/8 w - - 0 1',
    '8/3b4/4k3/8/8/4KB2/8/8 w - - 0 1'].forEach(function (fen) {
    assert.strictEqual(new C.Position(fen).status().reason, 'insufficient', fen);
  });
  ['8/2b5/4k3/8/8/4KB2/8/8 w - - 0 1', '8/8/4k3/8/8/3NKN2/8/8 w - - 0 1', '8/8/4k3/8/8/4K3/4P3/8 w - - 0 1',
    '8/8/4kn2/8/8/4KN2/8/8 w - - 0 1'].forEach(function (fen) {
    assert.strictEqual(new C.Position(fen).status().over, false, fen);
  });
});
test('who could still checkmate, for when the other side runs out of time', function () {
  // FEN, then whether White and Black could mate
  [['8/8/4k3/8/8/4K3/8/8 w - - 0 1', false, false],
    ['k7/8/8/8/8/8/8/KR6 w - - 0 1', true, false],
    ['k7/p7/8/8/8/8/8/K7 w - - 0 1', false, true],
    ['k7/8/8/8/8/8/8/KN6 w - - 0 1', false, false], // a lone knight against a bare king
    ['k7/p7/8/8/8/8/8/KB6 w - - 0 1', true, true], // the black pawn can box its own king in
    ['k7/8/8/8/8/8/8/KNN5 w - - 0 1', true, false], // two knights can't force it, but could mate
    ['k7/8/8/8/8/8/8/KB1B4 w - - 0 1', false, false], // bishops on the same colour
    ['k7/8/8/8/8/8/8/KBB5 w - - 0 1', true, false]
  ].forEach(function (t) {
    var pos = new C.Position(t[0]);
    assert.strictEqual(pos.canMate(C.WHITE), t[1], t[0] + ' white');
    assert.strictEqual(pos.canMate(C.BLACK), t[2], t[0] + ' black');
  });
});
test('threefold repetition', function () {
  var g = new C.Game();
  'Nf3 Nf6 Ng1 Ng8 Nf3 Nf6 Ng1'.split(' ').forEach(function (s) { g.play(g.pos.moveFromSan(s)); });
  assert.strictEqual(g.status().over, false);
  g.play(g.pos.moveFromSan('Ng8'));
  assert.strictEqual(g.status().reason, 'repetition');
});
test('fifty-move rule', function () {
  var g = new C.Game('8/8/4k3/8/8/4K3/8/R7 w - - 99 80');
  assert.strictEqual(g.status().over, false);
  g.play(g.pos.moveFromSan('Ra2'));
  assert.strictEqual(g.status().reason, 'fifty');
});
test('mate on the 100th ply is still mate', function () {
  var g = new C.Game('6k1/5ppp/8/8/8/8/8/R5K1 w - - 99 80');
  g.play(g.pos.moveFromSan('Ra8'));
  assert.strictEqual(g.status().reason, 'checkmate');
});

console.log('PGN');
test('export and re-import', function () {
  var g = C.Game.fromPgn('1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 6. Re1 b5 7. Bb3 d6 8. c3 O-O 9. h3 Nb8 10. d4 Nbd7');
  var text = g.pgn({ White: 'You', Black: 'Bot "level 3"' }, '*');
  assert.ok(/\[Black "Bot \\"level 3\\""\]/.test(text), text);
  var back = C.Game.fromPgn(text);
  assert.deepStrictEqual(back.history.map(function (h) { return h.uci; }), g.history.map(function (h) { return h.uci; }));
  assert.strictEqual(back.headers.Black, 'Bot "level 3"');
  text.split('\n').forEach(function (line) { assert.ok(line.length <= 80, 'line too long: ' + line); });
});
test('comments, variations, NAGs and results are skipped', function () {
  var g = C.Game.fromPgn('[Event "x"]\n\n1. e4 {best by test} e5 (1... c5 2. Nf3 (2. c3)) 2. Nf3 $1 Nc6!? ; note\n3. Bc4 1-0');
  assert.deepStrictEqual(g.history.map(function (h) { return h.san; }), ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4']);
  assert.strictEqual(g.result, '1-0');
});
test('starts from a FEN header and numbers black-first games', function () {
  var fen = 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 3 3';
  var g = new C.Game(fen);
  g.play(g.pos.moveFromSan('Nf6'));
  var text = g.pgn({}, '*');
  assert.ok(/\[FEN "r1bqkbnr/.test(text) && /3\.\.\. Nf6/.test(text), text);
  assert.strictEqual(C.Game.fromPgn(text).pos.fen(), g.pos.fen());
});
test('illegal move gives a readable error', function () {
  assert.throws(function () { C.Game.fromPgn('1. e4 e5 2. Ke3'); }, /2\. Ke3/);
});
test('only the first game of several is read', function () {
  var g = C.Game.fromPgn('[Event "a"]\n\n1. d4 d5 *\n\n[Event "b"]\n\n1. e4 *');
  assert.strictEqual(g.history.length, 2);
});

console.log('\n' + passes + ' passed, ' + failures + ' failed');
process.exit(failures ? 1 : 0);
