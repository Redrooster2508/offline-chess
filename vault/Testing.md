---
tags: [testing]
---
# Testing

All test scripts are in the repository's `tests/` folder.

## Rules: `node tests/rules.test.js` (28 tests, ~2 s)
- **Perft** (counting every legal move sequence to a depth) against the published numbers for the start position (depth 5: 4,865,609), "Kiwipete", and the other standard test positions 3–6 plus a mirrored 4. These cover castling through and out of check, en passant (including discovered checks), promotions and pins. The board and hash must also come back unchanged after every unmake.
- The incremental hash matches a fresh one after a game
- FEN round trips; rejecting broken FENs; dropping unsupported castling rights; the en passant square only when a capture is possible
- SAN disambiguation by file, rank and square; none for a pinned piece; castling, promotions, check and mate suffixes; reading loose SAN
- Checkmate, stalemate, insufficient material (and positions that aren't), threefold repetition, the 50-move rule, mate on the 100th ply
- PGN: export and re-import, escaped quotes in tags, line length, comments, variations and NAGs skipped, FEN header with a black-first game, illegal move errors, only the first of several games

## Bot: `node tests/engine.test.js` (15 tests, ~20 s)
- Mate in one at levels 3–6; two mates in two (one is a zugzwang, see [[Bot]])
- Saves an attacked queen (levels 3–6); takes a free queen (levels 2–6)
- Beginner leaves its queen en prise ~90% of the time, Casual ~5% (60 tries each)
- K+Q v K and K+R v K converted to mate
- Avoids a threefold repetition when winning
- The search leaves the position untouched; every level returns a legal move; timing per level; speed (~1.9 million positions a second, depth 11 in 2 s on a middlegame)
- Every opening book line is legal; the book is used only from the standard start and only at levels 3+
- The worker source runs on its own in a fresh JavaScript context

## Browser: `node tests/browser.test.mjs` (Playwright 1.47; Chromium 24 checks, Firefox 21)
Serves the folder over HTTP and plays with a real mouse (and taps, in Chromium):

- First-visit dialog; dragging; tap-to-move with legal-move dots; refusing an illegal drop; the bot's reply
- Undo of move plus reply; reviewing moves by click and keyboard; returning by clicking the board
- Hint arrow; right-drag arrows and circles; the promotion picker (underpromotion to a knight); checkmate and the game-over dialog; resigning and undoing it
- Playing Black (the bot opens, the board turns); a reload keeps the game; PGN export, import and errors
- Two players with the board turning each move; settings (coordinates, board colours, dark mode)
- Layout at 1280×800, 1920×1080, 1024×700 and a 390×844 phone in light and dark: board fits, panel beside or below, no sideways scroll
- No console errors
- Chromium only: touch taps; **offline** (visit, go offline, reload, play the bot); manifest icons load
- Both: **opened from `file://`**, the bot plays (in a worker)

Screenshots go to `test-output/` and were checked by eye on 2026-11-30.

## Published site: `node tests/live.test.mjs [url]` (4 checks each in Chromium and Firefox)
Defaults to <https://redrooster2508.github.io/offline-chess/>:
- Loads with no console errors or failed requests; the bot plays
- The service worker keeps other apps' caches on the same origin and deletes only its own old ones. It sets up `someone-else` and `offline-chess-v0` caches from a 404 page on the origin first
- **Reopened with no network:** visit once with a saved profile, close the browser, then reopen it through a proxy nobody listens on. The saved game comes back and the bot plays (in its worker). This is the only offline check that covers Firefox, because Playwright's offline switch makes Firefox refuse the navigation before the service worker can answer it
- Manifest and icons load; a phone screenshot (Chromium, dark) and a desktop one (Firefox, light)

All 8 passed on 2026-11-30, right after the first deploy.

## Lessons
- **Screenshots caught what the checks passed:**
  - the hint arrow drawn as a huge black blob (a global `svg` icon style gave it a 2-square-wide stroke)
  - the "Save/Load" label cut off
  - the Install button always showing (`display` overrode `hidden`, the same bug as in Dual Captions)
  - black piece icons invisible on dark backgrounds
  - game-over buttons wrapping badly
- **Two of my own test positions were wrong.** One "mate in two" had a second key move that turned out not to mate (the pinned pawn could still step forward), and investigating it found a real bug: null-move pruning in zugzwang. Worth checking a failing test's premise before changing the code to fit it.
- Screenshots taken right after a dialog opens catch its fade-in; the tests wait 300 ms first.
