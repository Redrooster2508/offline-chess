---
tags: [architecture]
---
# Architecture

A static web app with no build step and no dependencies at run time: plain JavaScript files loaded in order by `index.html`.

## Files
| File | Role |
|---|---|
| `js/chess.js` | `ChessModule()`: `Position` (board, make/unmake, legal moves, SAN, status), `Game` (start FEN + history with SAN and the FEN after each move), `parsePgn`. See [[Rules and notation]] |
| `js/engine.js` | `EngineModule(C)`: evaluation, alpha-beta search, levels, opening book, `think()`. `EngineWorkerMain` and `engineWorkerSource()` build the worker. See [[Bot]] |
| `js/pieces.js` | `Pieces.install()` turns the SVG piece set into CSS classes `.wK`, `.bN`, … |
| `js/app.js` | Everything on the page: board rendering and input, clocks, panel, dialogs, sounds, saving, install prompt, service worker registration |
| `sw.js`, `manifest.webmanifest` | See [[Offline and installing]] |

## The bot's worker
The worker is made from the **source text** of `ChessModule`, `EngineModule` and `EngineWorkerMain` (`Function.prototype.toString`), put in a Blob URL. Browsers refuse `new Worker('file.js')` on a `file://` page, but accept a Blob worker, so the bot runs off the page thread even when `index.html` is opened from disk.

Because of that, `chess.js` and `engine.js` keep everything inside those functions, with nothing from the page. If the worker can't start, `Bot.runHere` thinks on the page instead (the page pauses briefly).

**Messages:** page → worker `{ id, fen: start FEN, moves: [uci…], level: 1-6 | 'hint', clock: { left, inc } | null }` (clock in ms, for the side to move). Worker → page `{ id, move: uci, score, depth, nodes, pv, book? }`. The worker replays the moves itself, so it knows the history and can see repetitions. A search can't be interrupted, so cancelling (undo, new game, your move during a hint) terminates the worker and a new one is made on the next request. The transposition table is lost when that happens.

## Page state (`app.js`)
- `state.game` is a `Game`. `state.view` is the ply being reviewed, or `null` for the live position. Earlier positions come from `game.fens`.
- `state.token` goes up whenever a bot answer would be stale (undo, new game, a move during a hint). Answers carrying an old token are dropped.
- `state.clock` is `null` without a clock, or `{ key, base, inc, left: [white, black], running, since, warned }`. `left` is each side's time when its clock last stopped; `running` is the colour whose clock runs (−1 before the first move and after the game); `since` is the `performance.now()` it started at, or 0 while paused. `timeLeft(color)` adds the two up. A 100 ms interval redraws the clocks and checks for a flag fall; it only runs while a clock is running. `clockMoved()` (from `afterMove`) adds the increment and starts the other clock. `flagFell()` is also checked before any move is accepted. `state.flagged` is the colour that ran out. See [[Rules and notation]] for the result.
- `update()` recomputes the status (stopping the clock if the game is over), redraws, and saves. `renderBoard(anim)` rebuilds all piece elements; `anim` slides the moved piece (and the castling rook) from its old square.
- Pieces sit in a layer above the squares and use `transform: translate(x*100%, y*100%)` at 12.5% size. Marks (last move, selection, dots, check) are a layer under the pieces; arrows are an SVG with `viewBox="0 0 8 8"` above them.
- Input is Pointer Events on the board element: left button to select, drag or click-move; right button for arrows and circles.

## Saving
`localStorage['offline-chess:v1']` = `{ settings, setup, game: { mode, human, level, flipped, resigned, flagged, fen, moves: [uci…], clock: { key, left, running, warned } | null } }`. On load the moves are replayed; a save that doesn't replay is ignored. The clock is saved with each move and again when the page is hidden or closed, so it picks up where it stopped. Storage failures (private mode) are ignored, and the game just isn't kept.
