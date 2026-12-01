---
tags: [rules]
---
# Rules and notation

All in `js/chess.js`.

## Board and moves
- **0x88 board:** square = rank × 16 + file, a1 = 0, h8 = 119. `sq & 0x88` is non-zero off the board, which also holds for the small negative numbers a step can produce.
- **Pieces:** type 1–6 (P N B R Q K), plus 8 for Black.
- **Moves** are one integer: from | to << 7 | promotion type << 14 | flags (capture, en passant, castle, double push, promotion).
- `generate()` makes pseudo-legal moves. `make()` plays one and undoes it at once, returning false, if it leaves the mover's king attacked. Legal moves are the ones `make()` accepts.
- Castling checks the king isn't in check and doesn't pass through or land on an attacked square. Rights are cleared by a mask whenever a move starts or ends on a king or rook home square, which also covers a rook being captured at home.
- **En passant:** the target square is only recorded when an enemy pawn stands next to the pawn that just moved two squares. That keeps the hash (and so repetition) right, and matches what most current programs write in FEN.

## Hashing and repetition
Zobrist keys come from a fixed seed, as two 32-bit halves (`lo`, `hi`), so the page and the worker agree. `repetitions()` counts earlier occurrences of the position, going back two plies at a time, no further than the last capture or pawn move.

## Game end (`status()`)
In this order: checkmate or stalemate, insufficient material, the 50-move rule (100 plies), threefold repetition. Checkmate on the 100th ply counts as mate. Insufficient material means bare kings, a single knight or bishop, or bishops only, all on one colour. K+N v K+N isn't counted, since mate is still possible there.

Draws by repetition and the 50-move rule are applied automatically, as most apps do, rather than waiting for a claim. See [[Decisions]].

**Out of time** (worked out in `app.js`, since only the page knows the clock): the player who ran out loses, unless the other side couldn't checkmate by any series of legal moves, which is a draw, as in FIDE article 6.9. `Position.canMate(color)` decides that. Any pawn, rook or queen can mate. With minor pieces only, a lone knight or bishop can mate only with the other side's own pieces boxing its king in, so it counts if the other side has anything besides its king. Against a bare king it takes two minor pieces, and two bishops on the same colour can't do it.

## Notation
- **SAN** with file, rank or full-square disambiguation among the *legal* moves only, so a pinned piece doesn't force it. `+` / `#` come from playing the move.
- **Reading SAN** (`moveFromSan`) first compares against generated SAN, then accepts looser forms: `Ngf3` when not needed, `Pe4`, `e2e4`, `0-0`, `e8Q`, lowercase promotion pieces, trailing `!?` and `e.p.`.
- **FEN** loading checks 8 ranks of 8 squares, known pieces, one king each, no pawns on the back ranks, and that the side not to move isn't in check. Castling rights the pieces can't support are dropped.
- **PGN:** export writes the seven standard tags (plus `SetUp`/`FEN` for a custom start, `TimeControl` for timed games such as `120` or `5400+30`, and `Termination` for resignations, draws and `time forfeit`), numbers black-first games `3...`, and wraps lines under 80 characters. Import reads the first game only and skips comments, `;` lines, nested variations, NAGs, move numbers and results. An illegal move gives an error naming it.
