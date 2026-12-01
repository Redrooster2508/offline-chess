/*
 * The bot: evaluation, alpha-beta search and a small opening book.
 *
 * It runs in a Web Worker made from the source text of ChessModule,
 * EngineModule and EngineWorkerMain (engineWorkerSource below). A worker made
 * that way also works when index.html is opened straight from disk, where
 * browsers refuse to load worker files.
 */
function EngineModule(C) {
  'use strict';

  var WHITE = C.WHITE;
  var PAWN = C.PAWN, KNIGHT = C.KNIGHT, BISHOP = C.BISHOP, ROOK = C.ROOK, QUEEN = C.QUEEN;
  var CAPTURE = C.CAPTURE, EP = C.EP, PROMO = C.PROMO;

  var MATE = 30000, INF = 32000, MATE_BOUND = MATE - 1000, MAX_PLY = 64;
  var EXACT = 1, LOWER = 2, UPPER = 3;

  // Strength levels. noise is added to every root move's score, and blunder
  // is the chance of playing a random legal move instead of searching. Depth 0
  // judges each move only by the position right after it, so pieces get left
  // hanging.
  var LEVELS = [
    null,
    { name: 'Beginner', depth: 0, noise: 200, blunder: 0.25 },
    { name: 'Casual', depth: 1, noise: 120, blunder: 0.08 },
    { name: 'Intermediate', depth: 2, noise: 60, book: true },
    { name: 'Advanced', depth: 4, noise: 20, book: true },
    { name: 'Expert', time: 900, book: true },
    { name: 'Master', time: 3000, book: true }
  ];
  var HINT = { time: 1000, book: true };

  var MG_VALUE = [0, 100, 320, 330, 490, 940, 0];
  var EG_VALUE = [0, 120, 300, 320, 530, 970, 0];
  var ORDER_VALUE = [0, 100, 320, 330, 500, 900, 2000];

  // Piece-square tables from White's side, laid out like a diagram (rank 8 first).
  var PST = [null, [
    // pawn, middlegame
    [0, 0, 0, 0, 0, 0, 0, 0,
      50, 50, 50, 50, 50, 50, 50, 50,
      10, 10, 20, 30, 30, 20, 10, 10,
      5, 5, 10, 25, 25, 10, 5, 5,
      0, 0, 0, 20, 20, 0, 0, 0,
      5, -5, -10, 0, 0, -10, -5, 5,
      5, 10, 10, -20, -20, 10, 10, 5,
      0, 0, 0, 0, 0, 0, 0, 0],
    // pawn, endgame
    [0, 0, 0, 0, 0, 0, 0, 0,
      70, 70, 70, 70, 70, 70, 70, 70,
      40, 40, 40, 40, 40, 40, 40, 40,
      25, 25, 25, 25, 25, 25, 25, 25,
      12, 12, 12, 12, 12, 12, 12, 12,
      5, 5, 5, 5, 5, 5, 5, 5,
      0, 0, 0, 0, 0, 0, 0, 0,
      0, 0, 0, 0, 0, 0, 0, 0]
  ], [
    // knight
    [-50, -40, -30, -30, -30, -30, -40, -50,
      -40, -20, 0, 0, 0, 0, -20, -40,
      -30, 0, 10, 15, 15, 10, 0, -30,
      -30, 5, 15, 20, 20, 15, 5, -30,
      -30, 0, 15, 20, 20, 15, 0, -30,
      -30, 5, 10, 15, 15, 10, 5, -30,
      -40, -20, 0, 5, 5, 0, -20, -40,
      -50, -40, -30, -30, -30, -30, -40, -50]
  ], [
    // bishop
    [-20, -10, -10, -10, -10, -10, -10, -20,
      -10, 0, 0, 0, 0, 0, 0, -10,
      -10, 0, 5, 10, 10, 5, 0, -10,
      -10, 5, 5, 10, 10, 5, 5, -10,
      -10, 0, 10, 10, 10, 10, 0, -10,
      -10, 10, 10, 10, 10, 10, 10, -10,
      -10, 5, 0, 0, 0, 0, 5, -10,
      -20, -10, -10, -10, -10, -10, -10, -20]
  ], [
    // rook
    [0, 0, 0, 0, 0, 0, 0, 0,
      5, 10, 10, 10, 10, 10, 10, 5,
      -5, 0, 0, 0, 0, 0, 0, -5,
      -5, 0, 0, 0, 0, 0, 0, -5,
      -5, 0, 0, 0, 0, 0, 0, -5,
      -5, 0, 0, 0, 0, 0, 0, -5,
      -5, 0, 0, 0, 0, 0, 0, -5,
      0, 0, 0, 5, 5, 0, 0, 0]
  ], [
    // queen
    [-20, -10, -10, -5, -5, -10, -10, -20,
      -10, 0, 0, 0, 0, 0, 0, -10,
      -10, 0, 5, 5, 5, 5, 0, -10,
      -5, 0, 5, 5, 5, 5, 0, -5,
      0, 0, 5, 5, 5, 5, 0, -5,
      -10, 5, 5, 5, 5, 5, 0, -10,
      -10, 0, 5, 0, 0, 0, 0, -10,
      -20, -10, -10, -5, -5, -10, -10, -20]
  ], [
    // king, middlegame: stay home behind the pawns
    [-30, -40, -40, -50, -50, -40, -40, -30,
      -30, -40, -40, -50, -50, -40, -40, -30,
      -30, -40, -40, -50, -50, -40, -40, -30,
      -30, -40, -40, -50, -50, -40, -40, -30,
      -20, -30, -30, -40, -40, -30, -30, -20,
      -10, -20, -20, -20, -20, -20, -20, -10,
      20, 20, 0, 0, 0, 0, 20, 20,
      20, 30, 10, 0, 0, 10, 30, 20],
    // king, endgame: come to the centre
    [-50, -40, -30, -20, -20, -30, -40, -50,
      -30, -20, -10, 0, 0, -10, -20, -30,
      -30, -10, 20, 30, 30, 20, -10, -30,
      -30, -10, 30, 40, 40, 30, -10, -30,
      -30, -10, 30, 40, 40, 30, -10, -30,
      -30, -10, 20, 30, 30, 20, -10, -30,
      -30, -30, 0, 0, 0, 0, -30, -30,
      -50, -30, -30, -30, -30, -30, -30, -50]
  ]];

  // Material plus table bonus, indexed [piece * 128 + square].
  var MG_T = new Int16Array(16 * 128), EG_T = new Int16Array(16 * 128);
  (function () {
    for (var t = 1; t <= 6; t++) {
      var mg = PST[t][0], eg = PST[t][1] || mg;
      for (var sq = 0; sq < 120; sq++) {
        if (sq & 0x88) { sq += 7; continue; }
        var w = (7 - (sq >> 4)) * 8 + (sq & 7), b = (sq >> 4) * 8 + (sq & 7);
        MG_T[t * 128 + sq] = MG_VALUE[t] + mg[w];
        EG_T[t * 128 + sq] = EG_VALUE[t] + eg[w];
        MG_T[(t | 8) * 128 + sq] = MG_VALUE[t] + mg[b];
        EG_T[(t | 8) * 128 + sq] = EG_VALUE[t] + eg[b];
      }
    }
  })();

  // Passed pawn bonus by how far the pawn has advanced.
  var PASSED_MG = [0, 5, 10, 15, 25, 40, 60, 0];
  var PASSED_EG = [0, 10, 15, 25, 45, 75, 120, 0];

  var pawnCount = new Int8Array(16), pawnMin = new Int8Array(16), pawnMax = new Int8Array(16);
  var pawnList = new Int32Array(16), rookList = new Int32Array(20);

  // Pawn cover in front of a king on its first two ranks.
  function shelter(b, k, color) {
    var r = k >> 4;
    if (color === WHITE ? r > 1 : r < 6) return 0;
    var pawn = PAWN | color << 3, dir = color === WHITE ? 16 : -16, bonus = 0;
    for (var df = -1; df <= 1; df++) {
      var f = (k & 7) + df;
      if (f < 0 || f > 7) continue;
      var s1 = k + df + dir, s2 = s1 + dir;
      if (b[s1] === pawn) bonus += 15;
      else if (!(s2 & 0x88) && b[s2] === pawn) bonus += 8;
      else bonus -= 10;
    }
    return bonus;
  }

  function centerDistance(sq) {
    var f = sq & 7, r = sq >> 4;
    return Math.max(3 - f, f - 4) + Math.max(3 - r, r - 4);
  }

  // Score in centipawns from the side to move's point of view.
  function evaluate(pos) {
    var b = pos.board, mgW = 0, mgB = 0, egW = 0, egB = 0, phase = 0;
    var bishopsW = 0, bishopsB = 0, matW = 0, matB = 0, nPawns = 0, nRooks = 0;
    var i, sq, f;
    for (f = 0; f < 16; f++) { pawnCount[f] = 0; pawnMin[f] = 8; pawnMax[f] = -1; }

    for (sq = 0; sq < 120; sq++) {
      if (sq & 0x88) { sq += 7; continue; }
      var p = b[sq];
      if (!p) continue;
      var black = p & 8;
      if (black) { mgB += MG_T[p * 128 + sq]; egB += EG_T[p * 128 + sq]; }
      else { mgW += MG_T[p * 128 + sq]; egW += EG_T[p * 128 + sq]; }
      switch (p & 7) {
        case PAWN:
          var idx = (black ? 8 : 0) + (sq & 7), r = sq >> 4;
          pawnCount[idx]++;
          if (r < pawnMin[idx]) pawnMin[idx] = r;
          if (r > pawnMax[idx]) pawnMax[idx] = r;
          pawnList[nPawns++] = sq;
          break;
        case KNIGHT:
          phase += 1;
          if (black) matB += 3; else matW += 3;
          break;
        case BISHOP:
          phase += 1;
          if (black) { matB += 3; bishopsB++; } else { matW += 3; bishopsW++; }
          break;
        case ROOK:
          phase += 2;
          if (black) matB += 5; else matW += 5;
          rookList[nRooks++] = sq;
          break;
        case QUEEN:
          phase += 4;
          if (black) matB += 9; else matW += 9;
          break;
      }
    }

    // Bare kings or a single minor piece can't win.
    if (!nPawns && matW <= 3 && matB <= 3) return 0;

    for (i = 0; i < nPawns; i++) {
      sq = pawnList[i];
      var isBlack = b[sq] & 8, own = isBlack ? 8 : 0, opp = isBlack ? 0 : 8, rank = sq >> 4;
      f = sq & 7;
      var smg = 0, seg = 0;
      if ((f === 0 || !pawnCount[own + f - 1]) && (f === 7 || !pawnCount[own + f + 1])) { smg -= 10; seg -= 15; }
      var passed = true;
      for (var ff = Math.max(0, f - 1); ff <= Math.min(7, f + 1); ff++) {
        if (isBlack ? pawnMin[opp + ff] < rank : pawnMax[opp + ff] > rank) { passed = false; break; }
      }
      if (passed) {
        var rel = isBlack ? 7 - rank : rank;
        smg += PASSED_MG[rel];
        seg += PASSED_EG[rel];
      }
      if (isBlack) { mgB += smg; egB += seg; } else { mgW += smg; egW += seg; }
    }
    for (f = 0; f < 8; f++) {
      if (pawnCount[f] > 1) { mgW -= 12 * (pawnCount[f] - 1); egW -= 20 * (pawnCount[f] - 1); }
      if (pawnCount[8 + f] > 1) { mgB -= 12 * (pawnCount[8 + f] - 1); egB -= 20 * (pawnCount[8 + f] - 1); }
    }
    for (i = 0; i < nRooks; i++) {
      sq = rookList[i];
      var rb = b[sq] & 8, mine = rb ? 8 : 0, theirs = rb ? 0 : 8, bonusMg = 0, bonusEg = 0;
      f = sq & 7;
      if (!pawnCount[mine + f]) {
        if (!pawnCount[theirs + f]) { bonusMg = 25; bonusEg = 10; } else { bonusMg = 12; bonusEg = 6; }
      }
      if (rb) { mgB += bonusMg; egB += bonusEg; } else { mgW += bonusMg; egW += bonusEg; }
    }
    if (bishopsW >= 2) { mgW += 30; egW += 50; }
    if (bishopsB >= 2) { mgB += 30; egB += 50; }
    mgW += shelter(b, pos.kings[0], 0);
    mgB += shelter(b, pos.kings[1], 1);

    if (phase > 24) phase = 24;
    var score = ((mgW - mgB) * phase + (egW - egB) * (24 - phase)) / 24;

    // With a big lead in a pawnless ending, herd the other king to the edge.
    if (phase <= 8) {
      var lead = matW - matB;
      if (lead >= 4 || lead <= -4) {
        var win = lead > 0 ? 0 : 1, lose = win ^ 1;
        var k1 = pos.kings[win], k2 = pos.kings[lose];
        var near = 14 - Math.abs((k1 & 7) - (k2 & 7)) - Math.abs((k1 >> 4) - (k2 >> 4));
        var mop = 10 * centerDistance(k2) + 4 * near;
        score += win === 0 ? mop : -mop;
      }
    }
    score += pos.side === WHITE ? 10 : -10;
    return pos.side === WHITE ? score | 0 : -score | 0;
  }

  // Whether passing the turn is a safe guess for null-move pruning. With a
  // lone minor piece or less, zugzwang is common and a pass would be the best
  // "move", so the bot must look at real moves.
  var NULL_WEIGHT = [0, 0, 3, 3, 5, 9, 0];
  function canPass(pos, side) {
    var b = pos.board, weight = 0;
    for (var sq = 0; sq < 120; sq++) {
      if (sq & 0x88) { sq += 7; continue; }
      var p = b[sq];
      if (p && (p >> 3) === side) weight += NULL_WEIGHT[p & 7];
    }
    return weight >= 5;
  }

  function toTT(score, ply) { return score > MATE_BOUND ? score + ply : score < -MATE_BOUND ? score - ply : score; }
  function fromTT(score, ply) { return score > MATE_BOUND ? score - ply : score < -MATE_BOUND ? score + ply : score; }

  function Engine(ttBits) {
    var size = 1 << (ttBits || 19);
    this.ttMask = size - 1;
    this.ttHi = new Int32Array(size);
    this.ttMove = new Int32Array(size);
    this.ttScore = new Int16Array(size);
    this.ttDepth = new Int8Array(size);
    this.ttFlag = new Uint8Array(size);
    this.killers = new Int32Array(MAX_PLY * 2);
    this.history = new Int32Array(2 * 128 * 128);
    this.pv = new Int32Array(MAX_PLY * MAX_PLY);
    this.pvLen = new Int32Array(MAX_PLY + 1);
    this.moves = [];
    this.scores = [];
    for (var i = 0; i <= MAX_PLY; i++) {
      this.moves.push(new Int32Array(C.MAX_MOVES));
      this.scores.push(new Int32Array(C.MAX_MOVES));
    }
  }

  Engine.prototype.timeUp = function () {
    if ((++this.nodes & 1023) === 0 && this.canStop && Date.now() > this.deadline) this.stopped = true;
    return this.stopped;
  };

  Engine.prototype.scoreMoves = function (moves, scores, n, ttMove, ply) {
    var b = this.pos.board, side = this.pos.side;
    var k1 = this.killers[ply * 2], k2 = this.killers[ply * 2 + 1];
    for (var i = 0; i < n; i++) {
      var m = moves[i], s;
      if (m === ttMove) s = 2000000;
      else if (m & CAPTURE) {
        var victim = m & EP ? PAWN : b[m >> 7 & 127] & 7;
        s = 1000000 + ORDER_VALUE[victim] * 10 - (b[m & 127] & 7);
        if (m & PROMO) s += ORDER_VALUE[m >> 14 & 7];
      } else if (m & PROMO) s = 900000 + (m >> 14 & 7);
      else if (m === k1) s = 800000;
      else if (m === k2) s = 790000;
      else s = Math.min(700000, this.history[side * 16384 + (m & 127) * 128 + (m >> 7 & 127)]);
      scores[i] = s;
    }
  };

  // Swaps the best-scored move from i onwards into slot i and returns it.
  function pick(moves, scores, i, n) {
    var bi = i, bs = scores[i];
    for (var j = i + 1; j < n; j++) if (scores[j] > bs) { bs = scores[j]; bi = j; }
    var m = moves[bi];
    moves[bi] = moves[i]; moves[i] = m;
    scores[bi] = scores[i]; scores[i] = bs;
    return m;
  }

  Engine.prototype.negamax = function (depth, alpha, beta, ply, allowNull) {
    var pos = this.pos;
    this.pvLen[ply] = ply;
    if (this.timeUp()) return 0;
    var pvNode = beta - alpha > 1;
    if (ply > 0) {
      if (pos.half >= 100 || pos.isRepeat()) return 0;
      if (ply >= MAX_PLY - 1) return evaluate(pos);
      if (alpha < -MATE + ply) alpha = -MATE + ply;
      if (beta > MATE - ply - 1) beta = MATE - ply - 1;
      if (alpha >= beta) return alpha;
    }
    var inCheck = pos.inCheck();
    if (inCheck) depth++;
    if (depth <= 0) return this.quiesce(alpha, beta, ply);

    var idx = pos.lo & this.ttMask, ttMove = 0;
    if (this.ttFlag[idx] && this.ttHi[idx] === pos.hi) {
      ttMove = this.ttMove[idx];
      if (!pvNode && this.ttDepth[idx] >= depth) {
        var ts = fromTT(this.ttScore[idx], ply), fl = this.ttFlag[idx];
        if (fl === EXACT || (fl === LOWER && ts >= beta) || (fl === UPPER && ts <= alpha)) return ts;
      }
    }

    if (!pvNode && !inCheck && Math.abs(beta) < MATE_BOUND) {
      var ev = evaluate(pos);
      if (depth <= 3 && ev - 120 * depth >= beta) return ev;
      if (allowNull && depth >= 3 && ev >= beta && canPass(pos, pos.side)) {
        pos.makeNull();
        var ns = -this.negamax(depth - 1 - (depth >= 7 ? 3 : 2), -beta, -beta + 1, ply + 1, false);
        pos.unmake();
        if (this.stopped) return 0;
        if (ns >= beta) return ns >= MATE_BOUND ? beta : ns;
      }
    }

    var moves = this.moves[ply], scores = this.scores[ply];
    var n = pos.generate(moves, false);
    this.scoreMoves(moves, scores, n, ttMove, ply);
    var best = -INF, bestMove = 0, legal = 0, origAlpha = alpha;
    for (var i = 0; i < n; i++) {
      var m = pick(moves, scores, i, n), ms = scores[i];
      if (!pos.make(m)) continue;
      legal++;
      var quiet = !(m & (CAPTURE | PROMO)), score;
      if (legal === 1) {
        score = -this.negamax(depth - 1, -beta, -alpha, ply + 1, true);
      } else {
        var red = 0;
        if (depth >= 3 && legal > 3 && quiet && !inCheck && ms < 790000 && !pos.inCheck()) red = legal > 10 ? 2 : 1;
        score = -this.negamax(depth - 1 - red, -alpha - 1, -alpha, ply + 1, true);
        if (score > alpha && red) score = -this.negamax(depth - 1, -alpha - 1, -alpha, ply + 1, true);
        if (score > alpha && score < beta) score = -this.negamax(depth - 1, -beta, -alpha, ply + 1, true);
      }
      pos.unmake();
      if (this.stopped) return 0;
      if (score > best) {
        best = score;
        bestMove = m;
        if (score > alpha) {
          alpha = score;
          var row = ply * MAX_PLY, next = (ply + 1) * MAX_PLY;
          this.pv[row + ply] = m;
          for (var k = ply + 1; k < this.pvLen[ply + 1]; k++) this.pv[row + k] = this.pv[next + k];
          this.pvLen[ply] = Math.max(ply + 1, this.pvLen[ply + 1]);
          if (alpha >= beta) {
            if (quiet) {
              if (this.killers[ply * 2] !== m) {
                this.killers[ply * 2 + 1] = this.killers[ply * 2];
                this.killers[ply * 2] = m;
              }
              this.history[pos.side * 16384 + (m & 127) * 128 + (m >> 7 & 127)] += depth * depth;
            }
            break;
          }
        }
      }
    }
    if (!legal) return inCheck ? -MATE + ply : 0;

    this.ttHi[idx] = pos.hi;
    this.ttMove[idx] = bestMove;
    this.ttScore[idx] = toTT(best, ply);
    this.ttDepth[idx] = depth;
    this.ttFlag[idx] = best >= beta ? LOWER : best > origAlpha ? EXACT : UPPER;
    return best;
  };

  // Captures and promotions only, until the position is quiet.
  Engine.prototype.quiesce = function (alpha, beta, ply) {
    if (this.timeUp()) return 0;
    var pos = this.pos, stand = evaluate(pos);
    if (ply >= MAX_PLY - 1 || stand >= beta) return stand;
    if (stand > alpha) alpha = stand;
    var moves = this.moves[ply], scores = this.scores[ply];
    var n = pos.generate(moves, true), best = stand;
    this.scoreMoves(moves, scores, n, 0, ply);
    for (var i = 0; i < n; i++) {
      var m = pick(moves, scores, i, n);
      if (!(m & PROMO)) {
        var victim = m & EP ? PAWN : pos.board[m >> 7 & 127] & 7;
        if (stand + ORDER_VALUE[victim] + 200 < alpha) continue;
      }
      if (!pos.make(m)) continue;
      var score = -this.quiesce(-beta, -alpha, ply + 1);
      pos.unmake();
      if (this.stopped) return 0;
      if (score > best) {
        best = score;
        if (score > alpha) {
          alpha = score;
          if (score >= beta) break;
        }
      }
    }
    return best;
  };

  // Picks a move for pos. opts: { depth, time (ms), noise, blunder }.
  // Returns { move, score, depth, nodes, pv, time } or null with no legal moves.
  Engine.prototype.search = function (pos, opts) {
    var start = Date.now();
    var legal = pos.legalMoves();
    if (!legal.length) return null;
    this.pos = pos;
    this.nodes = 0;
    this.stopped = false;
    this.canStop = false;
    this.deadline = start + (opts.time || 60000);
    this.killers.fill(0);
    this.history.fill(0);
    if (legal.length === 1) return { move: legal[0], score: 0, depth: 0, nodes: 0, pv: [legal[0]], time: 0 };
    if (opts.noise) return this.searchNoisy(pos, legal, opts, start);

    var maxDepth = opts.depth || MAX_PLY - 8, timeLimit = opts.time || 60000;
    var best = legal[0], bestScore = 0, done = 0, pv = [best], prev = 0;
    for (var d = 1; d <= maxDepth; d++) {
      var window = 35, alpha = d >= 4 ? prev - window : -INF, beta = d >= 4 ? prev + window : INF, score;
      for (;;) {
        score = this.negamax(d, alpha, beta, 0, false);
        if (this.stopped) break;
        if (score <= alpha) alpha = -INF;
        else if (score >= beta) beta = INF;
        else break;
      }
      if (this.stopped) break;
      prev = bestScore = score;
      done = d;
      best = this.pv[0];
      pv = Array.prototype.slice.call(this.pv.subarray(0, this.pvLen[0]));
      this.canStop = true;
      if (Math.abs(score) > MATE_BOUND && MATE - Math.abs(score) <= d) break;
      if (Date.now() - start > timeLimit * 0.45) break;
    }
    return { move: best, score: bestScore, depth: done, nodes: this.nodes, pv: pv, time: Date.now() - start };
  };

  // For the weaker levels: score every root move, add noise, keep the best.
  Engine.prototype.searchNoisy = function (pos, legal, opts, start) {
    if (opts.blunder && Math.random() < opts.blunder) {
      var r = legal[Math.random() * legal.length | 0];
      return { move: r, score: 0, depth: 0, nodes: 0, pv: [r], time: 0 };
    }
    var depth = opts.depth || 0, best = legal[0], bestNoisy = -Infinity, bestScore = 0;
    this.canStop = !!opts.time; // on a clock: keep the best of the moves scored in time
    for (var i = 0; i < legal.length; i++) {
      pos.make(legal[i]);
      var s = depth ? -this.negamax(depth - 1, -INF, INF, 1, true) : -evaluate(pos);
      pos.unmake();
      if (this.stopped) break;
      var noisy = s + (Math.random() * 2 - 1) * opts.noise;
      if (noisy > bestNoisy) { bestNoisy = noisy; best = legal[i]; bestScore = s; }
    }
    return { move: best, score: bestScore, depth: depth, nodes: this.nodes, pv: [best], time: Date.now() - start };
  };

  // Well-known opening lines in UCI. Lines sharing a prefix make the more
  // popular first moves more likely.
  var BOOK = [
    'e2e4 e7e5 g1f3 b8c6 f1c4 f8c5 c2c3 g8f6 d2d3 d7d6 e1g1 e8g8',
    'e2e4 e7e5 g1f3 b8c6 f1c4 g8f6 d2d3 f8e7 e1g1 e8g8 f1e1 d7d6',
    'e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 b5a4 g8f6 e1g1 f8e7 f1e1 b7b5 a4b3 d7d6 c2c3 e8g8',
    'e2e4 e7e5 g1f3 b8c6 f1b5 g8f6 e1g1 f6e4 d2d4 e4d6 b5c6 d7c6 d4e5 d6f5',
    'e2e4 e7e5 g1f3 b8c6 d2d4 e5d4 f3d4 g8f6 d4c6 b7c6 e4e5 d8e7 d1e2 f6d5',
    'e2e4 e7e5 g1f3 g8f6 f3e5 d7d6 e5f3 f6e4 d2d4 d6d5 f1d3 b8c6',
    'e2e4 c7c5 g1f3 d7d6 d2d4 c5d4 f3d4 g8f6 b1c3 a7a6 c1e3 e7e5',
    'e2e4 c7c5 g1f3 b8c6 d2d4 c5d4 f3d4 g8f6 b1c3 d7d6 c1g5 e7e6',
    'e2e4 c7c5 g1f3 e7e6 d2d4 c5d4 f3d4 b8c6 b1c3 d8c7',
    'e2e4 c7c5 c2c3 g8f6 e4e5 f6d5 d2d4 c5d4 g1f3 b8c6',
    'e2e4 e7e6 d2d4 d7d5 b1c3 g8f6 c1g5 f8e7 e4e5 f6d7 g5e7 d8e7',
    'e2e4 e7e6 d2d4 d7d5 e4e5 c7c5 c2c3 b8c6 g1f3 d8b6',
    'e2e4 c7c6 d2d4 d7d5 b1c3 d5e4 c3e4 c8f5 e4g3 f5g6 h2h4 h7h6',
    'e2e4 c7c6 d2d4 d7d5 e4e5 c8f5 g1f3 e7e6 f1e2 c6c5',
    'e2e4 d7d5 e4d5 d8d5 b1c3 d5a5 d2d4 g8f6 g1f3 c8f5',
    'e2e4 d7d6 d2d4 g8f6 b1c3 g7g6 g1f3 f8g7 f1e2 e8g8 e1g1',
    'd2d4 d7d5 c2c4 e7e6 b1c3 g8f6 c1g5 f8e7 e2e3 e8g8 g1f3 h7h6',
    'd2d4 d7d5 c2c4 d5c4 g1f3 g8f6 e2e3 e7e6 f1c4 c7c5 e1g1 a7a6',
    'd2d4 d7d5 c2c4 c7c6 g1f3 g8f6 b1c3 d5c4 a2a4 c8f5 e2e3 e7e6',
    'd2d4 d7d5 c1f4 g8f6 e2e3 e7e6 g1f3 c7c5 c2c3 b8c6',
    'd2d4 g8f6 c2c4 g7g6 b1c3 f8g7 e2e4 d7d6 g1f3 e8g8 f1e2 e7e5',
    'd2d4 g8f6 c2c4 g7g6 b1c3 d7d5 c4d5 f6d5 e2e4 d5c3 b2c3 f8g7',
    'd2d4 g8f6 c2c4 e7e6 b1c3 f8b4 e2e3 e8g8 f1d3 d7d5 g1f3 c7c5',
    'd2d4 g8f6 c2c4 e7e6 g1f3 b7b6 g2g3 c8a6 b2b3 f8b4 c1d2 b4e7',
    'd2d4 g8f6 c2c4 e7e6 g2g3 d7d5 f1g2 f8e7 g1f3 e8g8 e1g1 d5c4',
    'd2d4 f7f5 g2g3 g8f6 f1g2 e7e6 g1f3 f8e7 e1g1 e8g8 c2c4 d7d6',
    'c2c4 e7e5 b1c3 g8f6 g1f3 b8c6 g2g3 d7d5 c4d5 f6d5 f1g2 d5b6',
    'c2c4 g8f6 b1c3 e7e6 e2e4 d7d5 e4e5 d5d4',
    'g1f3 d7d5 g2g3 g8f6 f1g2 e7e6 e1g1 f8e7 d2d3 e8g8',
    'g1f3 g8f6 c2c4 g7g6 b1c3 f8g7 e2e4 d7d6 d2d4 e8g8'
  ].map(function (s) { return s.split(' '); });

  function bookMove(played) {
    var options = [];
    BOOK.forEach(function (line) {
      if (line.length <= played.length) return;
      for (var j = 0; j < played.length; j++) if (line[j] !== played[j]) return;
      options.push(line[played.length]);
    });
    return options.length ? options[Math.random() * options.length | 0] : null;
  }

  // How long to think with left ms on the clock and inc ms added per move:
  // about a fortieth of what's left, so the clock is never run down.
  function moveTime(left, inc) {
    return Math.max(20, Math.min(left / 40 + inc * 0.75, left / 5));
  }

  // Answers a request from the page:
  // { fen: starting FEN, moves: [uci...], level: 1-6 or 'hint',
  //   clock: optional { left, inc } in ms for the side to move }.
  function think(engine, req) {
    var pos = new C.Position(req.fen), moves = req.moves || [];
    for (var i = 0; i < moves.length; i++) {
      var mv = pos.moveFromUci(moves[i]);
      if (!mv) break;
      pos.make(mv);
    }
    var opts = req.level === 'hint' ? HINT : LEVELS[req.level] || LEVELS[3];
    if (req.clock) {
      var budget = moveTime(req.clock.left, req.clock.inc || 0);
      opts = Object.assign({}, opts, { time: Math.min(opts.time || Infinity, budget) });
    }
    if (opts.book && req.fen === C.START_FEN) {
      var bm = bookMove(moves);
      if (bm && pos.moveFromUci(bm)) return { move: bm, book: true, score: 0, depth: 0, nodes: 0, pv: [bm] };
    }
    var res = engine.search(pos, opts);
    if (!res) return { move: null };
    return {
      move: C.uci(res.move), score: res.score, depth: res.depth, nodes: res.nodes,
      time: res.time, pv: res.pv.map(C.uci)
    };
  }

  return {
    LEVELS: LEVELS, BOOK: BOOK, MATE: MATE,
    Engine: Engine, evaluate: evaluate, think: think, bookMove: bookMove, moveTime: moveTime
  };
}

function EngineWorkerMain(scope) {
  var C = ChessModule(), E = EngineModule(C), engine = new E.Engine();
  scope.onmessage = function (e) {
    var res = E.think(engine, e.data);
    res.id = e.data.id;
    scope.postMessage(res);
  };
}

function engineWorkerSource() {
  return [ChessModule, EngineModule, EngineWorkerMain].map(String).join('\n\n') + '\n\nEngineWorkerMain(self);\n';
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { EngineModule: EngineModule, EngineWorkerMain: EngineWorkerMain };
}
