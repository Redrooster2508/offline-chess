/*
 * Chess rules: board state, legal moves, SAN, FEN and PGN.
 *
 * The page and the bot's worker both use this file. The worker is built from
 * the source text of ChessModule (see engine.js), so everything must live
 * inside the function and nothing in it may touch the page.
 */
function ChessModule() {
  'use strict';

  var WHITE = 0, BLACK = 1;
  var PAWN = 1, KNIGHT = 2, BISHOP = 3, ROOK = 4, QUEEN = 5, KING = 6;

  // Squares are 0x88 indexes (rank * 16 + file, a1 = 0, h8 = 119). Pieces are
  // type | colour << 3. A move is one int: from | to << 7 | promotion type << 14 | flags.
  var CAPTURE = 1 << 17, EP = 1 << 18, CASTLE = 1 << 19, DOUBLE = 1 << 20, PROMO = 1 << 21;

  var WK = 1, WQ = 2, BK = 4, BQ = 8;
  var START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  var FILES = 'abcdefgh';
  var LETTERS = ' PNBRQK';
  var MAX_MOVES = 320;

  var KNIGHT_STEPS = [33, 31, 18, 14, -14, -18, -31, -33];
  var KING_STEPS = [17, 16, 15, 1, -1, -15, -16, -17];
  var BISHOP_DIRS = [17, 15, -15, -17];
  var ROOK_DIRS = [16, 1, -1, -16];

  // Castling rights that survive a move from or to each square.
  var CASTLE_MASK = new Int32Array(128).fill(15);
  CASTLE_MASK[0] = 15 & ~WQ;
  CASTLE_MASK[4] = 15 & ~(WK | WQ);
  CASTLE_MASK[7] = 15 & ~WK;
  CASTLE_MASK[112] = 15 & ~BQ;
  CASTLE_MASK[116] = 15 & ~(BK | BQ);
  CASTLE_MASK[119] = 15 & ~BK;

  // Zobrist keys as pairs of 32-bit halves, from a fixed seed so every copy agrees.
  var seed = 0x2545f491;
  function rand32() {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return seed | 0;
  }
  function keys(n) {
    var a = new Int32Array(n * 2);
    for (var i = 0; i < a.length; i++) a[i] = rand32();
    return a;
  }
  var Z_PIECE = keys(16 * 128);
  var Z_CASTLE = keys(16);
  var Z_EP = keys(8);
  var Z_SIDE = keys(1);

  function sqName(sq) { return FILES[sq & 7] + ((sq >> 4) + 1); }
  function parseSq(s) {
    if (!/^[a-h][1-8]$/.test(s)) return -1;
    return (s.charCodeAt(1) - 49) * 16 + (s.charCodeAt(0) - 97);
  }
  function pieceChar(p) {
    var c = ' pnbrqk'[p & 7];
    return p & 8 ? c : c.toUpperCase();
  }
  function uci(m) {
    var promo = m >> 14 & 7;
    return sqName(m & 127) + sqName(m >> 7 & 127) + (promo ? ' pnbrqk'[promo] : '');
  }
  function addPromotions(out, n, from, to, flags) {
    out[n++] = from | to << 7 | QUEEN << 14 | PROMO | flags;
    out[n++] = from | to << 7 | KNIGHT << 14 | PROMO | flags;
    out[n++] = from | to << 7 | ROOK << 14 | PROMO | flags;
    out[n++] = from | to << 7 | BISHOP << 14 | PROMO | flags;
    return n;
  }

  function Position(fen) {
    this.board = new Int8Array(128);
    this.kings = new Int32Array(2);
    this.side = WHITE;
    this.castling = 0;
    this.ep = -1;      // set only when a capture there is possible
    this.half = 0;     // plies since the last capture or pawn move
    this.full = 1;
    this.lo = 0;       // position hash
    this.hi = 0;
    this.ply = 0;      // moves made since load()
    // Undo stack, one entry per ply.
    this.uMove = []; this.uCap = []; this.uCastle = []; this.uEp = [];
    this.uHalf = []; this.uLo = []; this.uHi = [];
    this.load(fen || START_FEN);
  }

  Position.prototype.load = function (fen) {
    var parts = String(fen).trim().split(/\s+/);
    var rows = parts[0].split('/');
    if (rows.length !== 8) throw new Error('A FEN needs 8 ranks separated by "/".');
    var b = new Int8Array(128), kings = [-1, -1], kingCount = [0, 0];
    for (var r = 0; r < 8; r++) {
      var rank = 7 - r, file = 0, row = rows[r];
      for (var i = 0; i < row.length; i++) {
        var ch = row[i];
        if (ch >= '1' && ch <= '8') { file += ch.charCodeAt(0) - 48; continue; }
        var t = 'pnbrqk'.indexOf(ch.toLowerCase()) + 1;
        if (!t) throw new Error('Unknown piece "' + ch + '" in the FEN.');
        if (file > 7) throw new Error('Rank ' + (rank + 1) + ' has more than 8 squares.');
        if (t === PAWN && (rank === 0 || rank === 7)) throw new Error('Pawns can\'t stand on the first or last rank.');
        var color = ch === ch.toLowerCase() ? BLACK : WHITE;
        b[rank * 16 + file] = t | color << 3;
        if (t === KING) { kings[color] = rank * 16 + file; kingCount[color]++; }
        file++;
      }
      if (file !== 8) throw new Error('Rank ' + (rank + 1) + ' doesn\'t have 8 squares.');
    }
    if (kingCount[0] !== 1 || kingCount[1] !== 1) throw new Error('Each side needs exactly one king.');
    var side = parts[1] || 'w';
    if (side !== 'w' && side !== 'b') throw new Error('The side to move must be "w" or "b".');

    var c = 0, cs = parts[2] || '-';
    if (cs !== '-') {
      for (var j = 0; j < cs.length; j++) {
        var bit = { K: WK, Q: WQ, k: BK, q: BQ }[cs[j]];
        if (!bit) throw new Error('Castling rights must be made of K, Q, k and q.');
        c |= bit;
      }
    }
    // Drop rights the pieces can't back up.
    if (b[4] !== KING || b[7] !== ROOK) c &= ~WK;
    if (b[4] !== KING || b[0] !== ROOK) c &= ~WQ;
    if (b[116] !== (KING | 8) || b[119] !== (ROOK | 8)) c &= ~BK;
    if (b[116] !== (KING | 8) || b[112] !== (ROOK | 8)) c &= ~BQ;

    this.board.set(b);
    this.kings[0] = kings[0];
    this.kings[1] = kings[1];
    this.side = side === 'b' ? BLACK : WHITE;
    this.castling = c;
    this.half = Math.max(0, parseInt(parts[4], 10) || 0);
    this.full = Math.max(1, parseInt(parts[5], 10) || 1);
    this.ply = 0;
    this.uMove.length = this.uCap.length = this.uCastle.length = this.uEp.length = 0;
    this.uHalf.length = this.uLo.length = this.uHi.length = 0;

    this.ep = -1;
    var eps = parts[3] || '-';
    if (eps !== '-') {
      var e = parseSq(eps);
      if (e < 0) throw new Error('"' + eps + '" isn\'t an en passant square.');
      if (this.epCapturable(e)) this.ep = e;
    }
    if (this.attacked(this.kings[this.side ^ 1], this.side)) {
      throw new Error('The side that just moved is still in check.');
    }
    this.computeHash();
  };

  // Whether the side to move could capture en passant on square e.
  Position.prototype.epCapturable = function (e) {
    var b = this.board, us = this.side, fwd = us === WHITE ? 16 : -16;
    if ((e >> 4) !== (us === WHITE ? 5 : 2) || b[e] || b[e + fwd]) return false;
    if (b[e - fwd] !== (PAWN | (us ^ 1) << 3)) return false;
    var mine = PAWN | us << 3, l = e - fwd - 1, r = e - fwd + 1;
    return (!(l & 0x88) && b[l] === mine) || (!(r & 0x88) && b[r] === mine);
  };

  Position.prototype.computeHash = function () {
    var lo = 0, hi = 0;
    for (var sq = 0; sq < 120; sq++) {
      if (sq & 0x88) { sq += 7; continue; }
      var p = this.board[sq];
      if (p) { lo ^= Z_PIECE[(p * 128 + sq) * 2]; hi ^= Z_PIECE[(p * 128 + sq) * 2 + 1]; }
    }
    lo ^= Z_CASTLE[this.castling * 2]; hi ^= Z_CASTLE[this.castling * 2 + 1];
    if (this.ep >= 0) { lo ^= Z_EP[(this.ep & 7) * 2]; hi ^= Z_EP[(this.ep & 7) * 2 + 1]; }
    if (this.side === BLACK) { lo ^= Z_SIDE[0]; hi ^= Z_SIDE[1]; }
    this.lo = lo;
    this.hi = hi;
  };

  Position.prototype.fen = function () {
    var s = '';
    for (var rank = 7; rank >= 0; rank--) {
      var empty = 0;
      for (var file = 0; file < 8; file++) {
        var p = this.board[rank * 16 + file];
        if (!p) { empty++; continue; }
        if (empty) { s += empty; empty = 0; }
        s += pieceChar(p);
      }
      if (empty) s += empty;
      if (rank) s += '/';
    }
    var c = (this.castling & WK ? 'K' : '') + (this.castling & WQ ? 'Q' : '') +
      (this.castling & BK ? 'k' : '') + (this.castling & BQ ? 'q' : '');
    return s + ' ' + (this.side ? 'b' : 'w') + ' ' + (c || '-') + ' ' +
      (this.ep >= 0 ? sqName(this.ep) : '-') + ' ' + this.half + ' ' + this.full;
  };

  Position.prototype.attacked = function (sq, by) {
    var b = this.board, col = by << 3, s, p, d, i;
    if (by === WHITE) {
      s = sq - 15; if (!(s & 0x88) && b[s] === PAWN) return true;
      s = sq - 17; if (!(s & 0x88) && b[s] === PAWN) return true;
    } else {
      s = sq + 15; if (!(s & 0x88) && b[s] === (PAWN | 8)) return true;
      s = sq + 17; if (!(s & 0x88) && b[s] === (PAWN | 8)) return true;
    }
    for (i = 0; i < 8; i++) {
      s = sq + KNIGHT_STEPS[i]; if (!(s & 0x88) && b[s] === (KNIGHT | col)) return true;
      s = sq + KING_STEPS[i]; if (!(s & 0x88) && b[s] === (KING | col)) return true;
    }
    for (i = 0; i < 4; i++) {
      d = BISHOP_DIRS[i];
      for (s = sq + d; !(s & 0x88); s += d) {
        p = b[s];
        if (p) { if (p === (BISHOP | col) || p === (QUEEN | col)) return true; break; }
      }
      d = ROOK_DIRS[i];
      for (s = sq + d; !(s & 0x88); s += d) {
        p = b[s];
        if (p) { if (p === (ROOK | col) || p === (QUEEN | col)) return true; break; }
      }
    }
    return false;
  };

  Position.prototype.inCheck = function () {
    return this.attacked(this.kings[this.side], this.side ^ 1);
  };

  // Pseudo-legal moves into out (an Int32Array of MAX_MOVES); returns the count.
  // With capturesOnly, quiet moves are left out but promotions are kept.
  Position.prototype.generate = function (out, capturesOnly) {
    var b = this.board, us = this.side, them = us ^ 1, n = 0;
    var fwd = us === WHITE ? 16 : -16;
    var startRank = us === WHITE ? 1 : 6, lastRank = us === WHITE ? 6 : 1;
    for (var sq = 0; sq < 120; sq++) {
      if (sq & 0x88) { sq += 7; continue; }
      var p = b[sq];
      if (!p || (p >> 3) !== us) continue;
      var t = p & 7, s, q, i, d;
      if (t === PAWN) {
        var rank = sq >> 4;
        for (i = -1; i <= 1; i += 2) {
          s = sq + fwd + i;
          if (s & 0x88) continue;
          q = b[s];
          if (q && (q >> 3) === them) {
            if (rank === lastRank) n = addPromotions(out, n, sq, s, CAPTURE);
            else out[n++] = sq | s << 7 | CAPTURE;
          } else if (s === this.ep) {
            out[n++] = sq | s << 7 | CAPTURE | EP;
          }
        }
        s = sq + fwd;
        if (!b[s]) {
          if (rank === lastRank) n = addPromotions(out, n, sq, s, 0);
          else if (!capturesOnly) {
            out[n++] = sq | s << 7;
            if (rank === startRank && !b[s + fwd]) out[n++] = sq | (s + fwd) << 7 | DOUBLE;
          }
        }
      } else if (t === KNIGHT || t === KING) {
        var steps = t === KNIGHT ? KNIGHT_STEPS : KING_STEPS;
        for (i = 0; i < 8; i++) {
          s = sq + steps[i];
          if (s & 0x88) continue;
          q = b[s];
          if (!q) { if (!capturesOnly) out[n++] = sq | s << 7; }
          else if ((q >> 3) === them) out[n++] = sq | s << 7 | CAPTURE;
        }
        if (t === KING && !capturesOnly) n = this.addCastles(out, n, sq);
      } else {
        var dirs = t === BISHOP ? BISHOP_DIRS : t === ROOK ? ROOK_DIRS : KING_STEPS;
        for (i = 0; i < dirs.length; i++) {
          d = dirs[i];
          for (s = sq + d; !(s & 0x88); s += d) {
            q = b[s];
            if (!q) { if (!capturesOnly) out[n++] = sq | s << 7; continue; }
            if ((q >> 3) === them) out[n++] = sq | s << 7 | CAPTURE;
            break;
          }
        }
      }
    }
    return n;
  };

  Position.prototype.addCastles = function (out, n, sq) {
    var b = this.board, c = this.castling, them = this.side ^ 1;
    var home = this.side === WHITE ? 4 : 116;
    var kingSide = this.side === WHITE ? WK : BK, queenSide = this.side === WHITE ? WQ : BQ;
    if (sq !== home || !(c & (kingSide | queenSide)) || this.attacked(home, them)) return n;
    if ((c & kingSide) && !b[home + 1] && !b[home + 2] &&
        !this.attacked(home + 1, them) && !this.attacked(home + 2, them)) {
      out[n++] = home | (home + 2) << 7 | CASTLE;
    }
    if ((c & queenSide) && !b[home - 1] && !b[home - 2] && !b[home - 3] &&
        !this.attacked(home - 1, them) && !this.attacked(home - 2, them)) {
      out[n++] = home | (home - 2) << 7 | CASTLE;
    }
    return n;
  };

  // Plays m. Returns false, with the board unchanged, if it would leave the
  // mover's king in check.
  Position.prototype.make = function (m) {
    var b = this.board, us = this.side, them = us ^ 1;
    var from = m & 127, to = m >> 7 & 127;
    var piece = b[from];
    var capSq = m & EP ? to + (us === WHITE ? -16 : 16) : to;
    var captured = b[capSq];
    var ply = this.ply;
    this.uMove[ply] = m; this.uCap[ply] = captured; this.uCastle[ply] = this.castling;
    this.uEp[ply] = this.ep; this.uHalf[ply] = this.half; this.uLo[ply] = this.lo; this.uHi[ply] = this.hi;
    this.ply = ply + 1;

    var lo = this.lo, hi = this.hi, k;
    k = (piece * 128 + from) * 2; lo ^= Z_PIECE[k]; hi ^= Z_PIECE[k + 1];
    if (captured) {
      k = (captured * 128 + capSq) * 2; lo ^= Z_PIECE[k]; hi ^= Z_PIECE[k + 1];
      b[capSq] = 0;
    }
    var placed = m & PROMO ? (m >> 14 & 7) | us << 3 : piece;
    b[from] = 0;
    b[to] = placed;
    k = (placed * 128 + to) * 2; lo ^= Z_PIECE[k]; hi ^= Z_PIECE[k + 1];
    if (m & CASTLE) {
      var rf = to > from ? from + 3 : from - 4, rt = to > from ? from + 1 : from - 1, rook = b[rf];
      b[rf] = 0;
      b[rt] = rook;
      k = (rook * 128 + rf) * 2; lo ^= Z_PIECE[k]; hi ^= Z_PIECE[k + 1];
      k = (rook * 128 + rt) * 2; lo ^= Z_PIECE[k]; hi ^= Z_PIECE[k + 1];
    }
    if ((piece & 7) === KING) this.kings[us] = to;

    lo ^= Z_CASTLE[this.castling * 2]; hi ^= Z_CASTLE[this.castling * 2 + 1];
    this.castling &= CASTLE_MASK[from] & CASTLE_MASK[to];
    lo ^= Z_CASTLE[this.castling * 2]; hi ^= Z_CASTLE[this.castling * 2 + 1];

    if (this.ep >= 0) { lo ^= Z_EP[(this.ep & 7) * 2]; hi ^= Z_EP[(this.ep & 7) * 2 + 1]; }
    this.ep = -1;
    if (m & DOUBLE) {
      var enemy = PAWN | them << 3;
      if ((!((to - 1) & 0x88) && b[to - 1] === enemy) || (!((to + 1) & 0x88) && b[to + 1] === enemy)) {
        this.ep = (from + to) >> 1;
        lo ^= Z_EP[(this.ep & 7) * 2]; hi ^= Z_EP[(this.ep & 7) * 2 + 1];
      }
    }

    this.half = captured || (piece & 7) === PAWN ? 0 : this.half + 1;
    if (us === BLACK) this.full++;
    this.side = them;
    lo ^= Z_SIDE[0]; hi ^= Z_SIDE[1];
    this.lo = lo;
    this.hi = hi;

    if (this.attacked(this.kings[us], them)) { this.unmake(); return false; }
    return true;
  };

  // Passes the turn (for the bot's null-move search).
  Position.prototype.makeNull = function () {
    var ply = this.ply;
    this.uMove[ply] = 0; this.uCap[ply] = 0; this.uCastle[ply] = this.castling;
    this.uEp[ply] = this.ep; this.uHalf[ply] = this.half; this.uLo[ply] = this.lo; this.uHi[ply] = this.hi;
    this.ply = ply + 1;
    if (this.ep >= 0) {
      this.lo ^= Z_EP[(this.ep & 7) * 2]; this.hi ^= Z_EP[(this.ep & 7) * 2 + 1];
      this.ep = -1;
    }
    this.half = 0; // repetitions don't reach back past a passed turn
    if (this.side === BLACK) this.full++;
    this.side ^= 1;
    this.lo ^= Z_SIDE[0]; this.hi ^= Z_SIDE[1];
  };

  Position.prototype.unmake = function () {
    var ply = --this.ply, m = this.uMove[ply], b = this.board, us = this.side ^ 1;
    this.side = us;
    if (m) {
      var from = m & 127, to = m >> 7 & 127;
      var piece = m & PROMO ? PAWN | us << 3 : b[to];
      b[from] = piece;
      b[to] = 0;
      if (m & EP) b[to + (us === WHITE ? -16 : 16)] = this.uCap[ply];
      else b[to] = this.uCap[ply];
      if (m & CASTLE) {
        var rf = to > from ? from + 3 : from - 4, rt = to > from ? from + 1 : from - 1;
        b[rf] = b[rt];
        b[rt] = 0;
      }
      if ((piece & 7) === KING) this.kings[us] = from;
    }
    this.castling = this.uCastle[ply];
    this.ep = this.uEp[ply];
    this.half = this.uHalf[ply];
    this.lo = this.uLo[ply];
    this.hi = this.uHi[ply];
    if (us === BLACK) this.full--;
  };

  Position.prototype.legalMoves = function () {
    var buf = new Int32Array(MAX_MOVES), n = this.generate(buf, false), res = [];
    for (var i = 0; i < n; i++) {
      if (this.make(buf[i])) { this.unmake(); res.push(buf[i]); }
    }
    return res;
  };

  Position.prototype.hasLegalMove = function () {
    var buf = new Int32Array(MAX_MOVES), n = this.generate(buf, false);
    for (var i = 0; i < n; i++) {
      if (this.make(buf[i])) { this.unmake(); return true; }
    }
    return false;
  };

  // How many times the current position has occurred, counting this one.
  Position.prototype.repetitions = function () {
    var count = 1;
    for (var i = this.ply - 4; i >= 0 && i >= this.ply - this.half; i -= 2) {
      if (this.uLo[i] === this.lo && this.uHi[i] === this.hi) count++;
    }
    return count;
  };

  // Faster check for the bot: has this position occurred before?
  Position.prototype.isRepeat = function () {
    for (var i = this.ply - 4; i >= 0 && i >= this.ply - this.half; i -= 2) {
      if (this.uLo[i] === this.lo && this.uHi[i] === this.hi) return true;
    }
    return false;
  };

  // Neither side can ever mate: kings with at most one minor piece, or only
  // bishops that all stand on the same colour.
  Position.prototype.insufficientMaterial = function () {
    var b = this.board, minors = 0, knights = 0, bishopColors = 0;
    for (var sq = 0; sq < 120; sq++) {
      if (sq & 0x88) { sq += 7; continue; }
      var t = b[sq] & 7;
      if (!t || t === KING) continue;
      if (t === PAWN || t === ROOK || t === QUEEN) return false;
      minors++;
      if (t === KNIGHT) knights++;
      else bishopColors |= 1 << (((sq >> 4) + (sq & 7)) & 1);
    }
    return minors <= 1 || (knights === 0 && bishopColors !== 3);
  };

  // Whether color could still checkmate by some series of legal moves, for
  // when the other side runs out of time: then it's a draw if not. A lone
  // minor piece can only mate with the other side's pieces in the way.
  Position.prototype.canMate = function (color) {
    var b = this.board, minors = 0, knights = 0, bishopColors = 0, theirs = 0;
    for (var sq = 0; sq < 120; sq++) {
      if (sq & 0x88) { sq += 7; continue; }
      var p = b[sq], t = p & 7;
      if (!t || t === KING) continue;
      if (p >> 3 !== color) { theirs++; continue; }
      if (t === PAWN || t === ROOK || t === QUEEN) return true;
      minors++;
      if (t === KNIGHT) knights++;
      else bishopColors |= 1 << (((sq >> 4) + (sq & 7)) & 1);
    }
    if (!minors) return false;
    if (theirs) return true;
    return minors >= 2 && (knights > 0 || bishopColors === 3);
  };

  // { over, reason, winner } where winner is WHITE, BLACK or -1 for a draw.
  Position.prototype.status = function () {
    var check = this.inCheck();
    if (!this.hasLegalMove()) {
      return check ? { over: true, reason: 'checkmate', winner: this.side ^ 1 } :
        { over: true, reason: 'stalemate', winner: -1 };
    }
    if (this.insufficientMaterial()) return { over: true, reason: 'insufficient', winner: -1 };
    if (this.half >= 100) return { over: true, reason: 'fifty', winner: -1 };
    if (this.repetitions() >= 3) return { over: true, reason: 'repetition', winner: -1 };
    return { over: false, check: check };
  };

  // Standard algebraic notation for a legal move. Pass the legal move list
  // if you already have it.
  Position.prototype.san = function (m, legal) {
    legal = legal || this.legalMoves();
    var b = this.board, from = m & 127, to = m >> 7 & 127, p = b[from], t = p & 7, s;
    if (m & CASTLE) {
      s = (to & 7) === 6 ? 'O-O' : 'O-O-O';
    } else if (t === PAWN) {
      s = m & CAPTURE ? FILES[from & 7] + 'x' + sqName(to) : sqName(to);
      if (m & PROMO) s += '=' + LETTERS[m >> 14 & 7];
    } else {
      s = LETTERS[t];
      var ambiguous = false, sameFile = false, sameRank = false;
      for (var i = 0; i < legal.length; i++) {
        var o = legal[i], of = o & 127;
        if (o === m || (o >> 7 & 127) !== to || b[of] !== p) continue;
        ambiguous = true;
        if ((of & 7) === (from & 7)) sameFile = true;
        if ((of >> 4) === (from >> 4)) sameRank = true;
      }
      if (ambiguous) s += !sameFile ? FILES[from & 7] : !sameRank ? (from >> 4) + 1 : sqName(from);
      if (m & CAPTURE) s += 'x';
      s += sqName(to);
    }
    if (this.make(m)) {
      if (this.inCheck()) s += this.hasLegalMove() ? '+' : '#';
      this.unmake();
    }
    return s;
  };

  // The legal move written as text (SAN, with some slack), or 0.
  Position.prototype.moveFromSan = function (text) {
    var clean = String(text).trim().replace(/[+#!?]+$/, '').replace(/\s*e\.?p\.?$/i, '').replace(/0/g, 'O');
    clean = clean.replace(/^([a-h](?:x[a-h])?[18])([QRBNqrbn])$/, '$1=$2')
      .replace(/=([qrbn])$/, function (_, c) { return '=' + c.toUpperCase(); });
    var legal = this.legalMoves(), i;
    for (i = 0; i < legal.length; i++) {
      if (this.san(legal[i], legal).replace(/[+#]$/, '') === clean) return legal[i];
    }
    // Over-specified moves such as "Ngf3" or "Pe4".
    var mm = /^([PNBRQK])?([a-h])?([1-8])?x?-?([a-h][1-8])(?:=?([NBRQ]))?$/.exec(clean);
    if (!mm) return 0;
    var type = mm[1] ? LETTERS.indexOf(mm[1]) : PAWN, file = mm[2] ? FILES.indexOf(mm[2]) : -1;
    var rank = mm[3] ? +mm[3] - 1 : -1, to = parseSq(mm[4]), promo = mm[5] ? LETTERS.indexOf(mm[5]) : 0;
    var found = 0, count = 0;
    for (i = 0; i < legal.length; i++) {
      var m = legal[i], from = m & 127;
      if ((this.board[from] & 7) !== type || (m >> 7 & 127) !== to || (m >> 14 & 7) !== promo) continue;
      if (file >= 0 && (from & 7) !== file) continue;
      if (rank >= 0 && (from >> 4) !== rank) continue;
      found = m;
      count++;
    }
    return count === 1 ? found : 0;
  };

  // The legal move in UCI form ("e2e4", "e7e8q"), or 0.
  Position.prototype.moveFromUci = function (text) {
    var s = String(text).trim().toLowerCase();
    var from = parseSq(s.slice(0, 2)), to = parseSq(s.slice(2, 4));
    var promo = s[4] ? ' pnbrqk'.indexOf(s[4]) : 0;
    if (from < 0 || to < 0 || promo < 0) return 0;
    var legal = this.legalMoves();
    for (var i = 0; i < legal.length; i++) {
      var m = legal[i];
      if ((m & 127) === from && (m >> 7 & 127) === to && (m >> 14 & 7) === promo) return m;
    }
    return 0;
  };

  // A game: the starting position plus every move played, with SAN and the
  // FEN after each one, so any earlier position can be shown.
  function Game(fen) {
    this.pos = new Position(fen || START_FEN);
    this.startFen = this.pos.fen();
    this.history = [];
    this.fens = [this.startFen];
  }

  Game.prototype.play = function (m) {
    var pos = this.pos, legal = pos.legalMoves();
    if (legal.indexOf(m) < 0) return null;
    var from = m & 127, to = m >> 7 & 127;
    var entry = {
      move: m,
      san: pos.san(m, legal),
      uci: uci(m),
      from: from,
      to: to,
      color: pos.side,
      piece: pos.board[from],
      captured: m & EP ? PAWN | (pos.side ^ 1) << 3 : pos.board[to]
    };
    pos.make(m);
    this.history.push(entry);
    this.fens.push(pos.fen());
    return entry;
  };

  Game.prototype.undo = function () {
    if (!this.history.length) return null;
    this.pos.unmake();
    this.fens.pop();
    return this.history.pop();
  };

  Game.prototype.status = function () { return this.pos.status(); };

  Game.prototype.pgn = function (tags, result) {
    result = result || '*';
    var t = {
      Event: 'Casual game', Site: '?', Date: '????.??.??', Round: '-',
      White: '?', Black: '?', Result: result
    };
    for (var key in tags) t[key] = tags[key];
    if (this.startFen !== START_FEN) { t.SetUp = '1'; t.FEN = this.startFen; }
    var head = Object.keys(t).map(function (k) {
      return '[' + k + ' "' + String(t[k]).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"]';
    }).join('\n');

    var parts = this.startFen.split(' '), num = +parts[5] || 1, words = [];
    for (var i = 0; i < this.history.length; i++) {
      var h = this.history[i];
      if (h.color === WHITE) words.push(num + '.');
      else if (i === 0) words.push(num + '...');
      words.push(h.san);
      if (h.color === BLACK) num++;
    }
    words.push(result);
    var lines = [], line = '';
    words.forEach(function (w) {
      if (line && line.length + 1 + w.length > 79) { lines.push(line); line = w; }
      else line = line ? line + ' ' + w : w;
    });
    lines.push(line);
    return head + '\n\n' + lines.join('\n') + '\n';
  };

  // Reads the first game in a PGN. Comments, variations and NAGs are dropped.
  function parsePgn(text) {
    var headers = {}, body = [], inMoves = false;
    var lines = String(text).replace(/\r/g, '').split('\n');
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i].trim();
      if (line[0] === '[') {
        if (inMoves) break; // the next game starts
        var mm = /^\[\s*(\w+)\s+"((?:[^"\\]|\\.)*)"\s*\]/.exec(line);
        if (mm) headers[mm[1]] = mm[2].replace(/\\(.)/g, '$1');
        continue;
      }
      if (line) inMoves = true;
      body.push(line);
    }
    var text2 = body.join('\n').replace(/\{[^}]*\}/g, ' ').replace(/;[^\n]*/g, ' ');
    var flat = '', depth = 0;
    for (var j = 0; j < text2.length; j++) {
      var ch = text2[j];
      if (ch === '(') depth++;
      else if (ch === ')') depth = Math.max(0, depth - 1);
      else if (!depth) flat += ch;
    }
    var moves = [], result = '*';
    flat.replace(/\$\d+/g, ' ').split(/\s+/).forEach(function (tok) {
      if (!tok) return;
      if (/^(1-0|0-1|1\/2-1\/2|\*)$/.test(tok)) { result = tok; return; }
      tok = tok.replace(/^\d+\.+/, '');
      if (tok && !/^\.+$/.test(tok)) moves.push(tok);
    });
    return { headers: headers, moves: moves, result: result };
  }

  Game.fromPgn = function (text) {
    var parsed = parsePgn(text);
    if (!parsed.moves.length && !parsed.headers.FEN) throw new Error('No moves found in that PGN.');
    var g = new Game(parsed.headers.FEN || START_FEN);
    for (var i = 0; i < parsed.moves.length; i++) {
      var m = g.pos.moveFromSan(parsed.moves[i]);
      if (!m) {
        var n = g.pos.full + (g.pos.side === WHITE ? '. ' : '... ');
        throw new Error('Move ' + n + parsed.moves[i] + ' isn\'t legal in that position.');
      }
      g.play(m);
    }
    g.headers = parsed.headers;
    g.result = parsed.result;
    return g;
  };

  return {
    WHITE: WHITE, BLACK: BLACK,
    PAWN: PAWN, KNIGHT: KNIGHT, BISHOP: BISHOP, ROOK: ROOK, QUEEN: QUEEN, KING: KING,
    CAPTURE: CAPTURE, EP: EP, CASTLE: CASTLE, DOUBLE: DOUBLE, PROMO: PROMO,
    START_FEN: START_FEN, MAX_MOVES: MAX_MOVES,
    Position: Position, Game: Game, parsePgn: parsePgn,
    sqName: sqName, parseSq: parseSq, uci: uci
  };
}

if (typeof module !== 'undefined' && module.exports) module.exports = ChessModule;
