---
tags: [decisions]
---
# Decisions

| Date | Decision | Why |
|---|---|---|
| 2026-11-30 | **Web app (PWA)**, not a native or Electron app | One codebase for computer and phone; installs from the browser and runs offline; nothing to download or sign |
| 2026-11-30 | **No dependencies, no build step, no CDN** | Every file is local, so offline means fully offline. Open `index.html` and it works |
| 2026-11-30 | **Own rules code and own bot** rather than chess.js or Stockfish (WASM) | Small (rules and bot ≈50 KB unminified, the whole app ≈125 KB), no licence questions, and the bot's strength can be tuned down. Stockfish would also be ~1 MB+ and GPL |
| 2026-11-30 | **Bot in a Blob worker** made from function source | Off the page thread so the board stays responsive, and it still works from `file://`, where file workers are refused. See [[Architecture]] |
| 2026-11-30 | **Six levels**: weak ones add noise to every root move's score and play some random moves; strong ones search by time | Real-feeling mistakes at low levels (hanging pieces) rather than just shallower search. See [[Bot]] |
| 2026-11-30 | **Opening book from level 3 up**, standard start only | Variety in the opening without a big book; low levels shouldn't play theory |
| 2026-11-30 | **Auto-draw** on threefold repetition and the 50-move rule | Simpler than claim buttons and what most apps do; insufficient material and stalemate are automatic under the rules anyway |
| 2026-11-30 | **Own SVG piece set** | Consistent look on every system (Unicode chess glyphs vary by font and can render as emoji), and no licensing for a borrowed set |
| 2026-11-30 | **Synthesised sounds** (Web Audio) | No audio files to cache; tiny |
| 2026-11-30 | Loading a PGN/FEN against the computer makes you **the side to move** | You load a position to play it; otherwise the bot would move straight away |
| 2026-11-30 | **Undo against the bot takes back your move and its reply** | So it's your turn again, as in most apps; two-player undo takes back one move |
| 2026-11-30 | **No null-move pruning with a lone minor piece or less** | Zugzwang is common there and null moves give wrong answers. See [[Bot]] |
| 2026-11-30 | Saved game in **`localStorage`**, as start FEN + UCI moves | Small, and replaying through the rules code rejects a damaged save |
| 2026-11-30 | **Public repository, hosted on GitHub Pages** from `main` (root), with `.nojekyll` | Free HTTPS, which a phone needs before it will install the app. Free Pages needs a public repository, as with the user's other projects. `.nojekyll` serves the files as they are, without running the vault notes through Jekyll |
| 2026-11-30 | **The service worker deletes only its own old caches** (`offline-chess-*`) | All of a user's Pages sites share the origin `redrooster2508.github.io`. Deleting every other cache would wipe the offline copy of any other app hosted there |
| 2026-12-01 | **Clocks: Off, blitz 2 / 5 / 10 min, and a full round of 90 min + 30 s a move** | The user asked for blitz at 2, 5 and 10 minutes and "a full timed chess round". Read that as the standard FIDE time control for a rated tournament game, 90 + 30. Blitz has no increment, as asked |
| 2026-12-01 | **The clocks start after White's first move** | As on most chess sites; time spent getting settled or reading the dialog doesn't count |
| 2026-12-01 | **The increment is added after every move**, the first included | As FIDE's "from move one"; Black's first move is timed, so White's has to get it too |
| 2026-12-01 | **The clock pauses while the app is hidden or closed** | On a phone, switching apps or locking the screen shouldn't lose you the game, and there is no remote opponent waiting. It does let a player stop the clock by switching away |
| 2026-12-01 | **No takebacks in timed games** | A timed round is played for real; also, undoing would need the clocks rewound |
| 2026-12-01 | **Out of time against too little material to mate is a draw** | FIDE article 6.9 |
| 2026-12-01 | **A loaded PGN/FEN is played on without a clock** | There's no record of the times in a PGN to carry on from |
