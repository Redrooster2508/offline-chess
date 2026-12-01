---
tags: [bot]
---
# Bot

All in `js/engine.js`. It runs in a worker (see [[Architecture]]) and uses the rules code from [[Rules and notation]].

## Search
- **Negamax alpha-beta** with iterative deepening and principal variation search (null windows after the first move)
- **Aspiration windows** (±35) from depth 4, widened to the full window on failure
- **Transposition table:** 2^19 entries in typed arrays (hash check, move, score, depth, bound). Mate scores are stored relative to the node
- **Move ordering:** table move, then captures by most valuable victim and least valuable attacker, promotions, two killer moves per ply, then the history heuristic
- **Pruning and reductions:**
  - reverse futility pruning at depth ≤ 3
  - null-move pruning (R = 2, or 3 from depth 7), skipped with a lone minor piece or less (see below)
  - late move reductions of 1–2 plies for quiet moves after the first three
- **Extensions:** one ply when in check
- **Quiescence search:** captures and promotions, with stand-pat and delta pruning
- **Draws in search:** repetition of any earlier position, the 50-move rule, mate distance pruning
- **Time:** checked every 1024 nodes once depth 1 is done. A new depth isn't started after 45% of the time is used. Stops early on a mate it has fully seen
- About **1.9 million positions a second** in Node on this machine; depth 11 in 2 s in a middlegame

## Evaluation (centipawns, side to move)
- Material and piece-square tables (tables in the style of the well-known "simplified evaluation function"), tapered between middlegame and endgame by phase (N/B 1, R 2, Q 4, out of 24)
- Pawns: doubled, isolated, passed (bonus grows with rank, more in the endgame)
- Rooks on open (+25) and half-open (+12) files; bishop pair; pawn shelter in front of a castled king
- **Mop-up:** in endings, with a lead of more than a minor piece, a bonus for pushing the other king to the edge and bringing your own king close. It converts K+Q v K and K+R v K (tested)
- A lone minor piece or less on both sides with no pawns scores 0
- +10 for having the move

## Levels
| Level | Name | Settings |
|---|---|---|
| 1 | Beginner | Each move scored by the position right after it (no look-ahead), noise ±200, 25% random moves |
| 2 | Casual | 1 ply + quiescence, noise ±120, 8% random |
| 3 | Intermediate | 2 plies, noise ±60, book |
| 4 | Advanced | 4 plies, noise ±20, book |
| 5 | Expert | 0.9 s per move, book |
| 6 | Master | 3 s per move, book |

The noisy levels score **every** root move with a full window, add uniform noise, and play the best total. Mates still win out, since their scores dwarf the noise. The page waits at least 450 ms before showing a reply, so fast levels don't feel abrupt.

**Hint** uses a 1 s search (with the book).

## On a clock
In timed games the page sends the bot its time left and the increment. `moveTime(left, inc)` gives it about a fortieth of what's left plus ¾ of the increment, never more than a fifth of what's left, and never less than 20 ms. That is a cap on the level's own setting, so Master still thinks up to 3 s when it has time. The depth-limited levels (1–4) stop scoring root moves when time runs out and keep the best of those scored so far; that only matters with a few seconds left. The page's 450 ms pause before showing a reply shrinks to a sixtieth of the bot's time left.

In a 2-minute game, a bot that used its whole share every move, plus the pause, would still have more than a second after 100 moves (tested). With 2 s left, every level answers in about 50 ms.

## Opening book
30 well-known lines in UCI: Italian, Ruy Lopez (main and Berlin), Scotch, Petrov, Sicilian (Najdorf, Classical, Taimanov-style, Alapin), French, Caro-Kann, Scandinavian, Pirc, Queen's Gambit (Declined, Accepted, Slav), London, King's Indian, Grünfeld, Nimzo-Indian, Queen's Indian, Catalan, Dutch, English, Réti. The bot picks at random among the lines matching the game so far, so common first moves come up more often. Used from level 3 up, only from the standard start. All lines are checked for legality by the tests.

## Zugzwang and null moves
Null-move pruning assumes passing is never better than the best real move. In zugzwang that's false. On the mate-in-two `kbK5/pp6/1P6/8/8/8/8/R7 w` (1.Ra6!), "passing" for Black looked safe because the bishop still guarded a7. So the search pruned Ra6 and never found the mate. Null moves are now only tried when the side to move has at least a rook's worth of pieces (N/B 3, R 5, Q 9). The test suite keeps this position.

## Level ladder (bot against bot)
Neighbouring levels, alternating colours, 2026-11-30. Score is for the stronger level:

| Match | Games | Score |
|---|---|---|
| 2 v 1 | 10 | 10 / 10 |
| 3 v 2 | 10 | 10 / 10 |
| 4 v 3 | 8 | 8 / 8 |
| 5 v 4 | 6 | 6 / 6 |
| 6 v 5 | 2 | 1.5 / 2 |

So each level is clearly stronger than the one below. Master v Expert is the closest step, and two games say little. How these compare with human ratings hasn't been measured.
