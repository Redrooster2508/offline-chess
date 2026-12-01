---
tags: [log]
---
# Changelog

Newest first. The narratives are in [[Log/2026-11-30]] and [[Log/2026-12-01]].

## 2026-12-01 · Clocks, 1.1.0
Commit `59c2ece`, live on GitHub Pages the same day.

- A *Clock* choice in the new game dialog: Off, blitz 2 / 5 / 10 min, or a full round of 90 min + 30 s a move. For both the bot and two players
- Clocks beside each player; only the side to move's runs; they start after White's first move; red and a beep when time is low; tenths under 10 s
- Running out of time loses, or draws if the other side couldn't mate (`Position.canMate`). See [[Rules and notation]]
- The bot plays to its clock: `moveTime()` caps each level's thinking. See [[Bot]]
- No takebacks in timed games. The clock pauses while the app is hidden or closed, and is saved with the game
- PGN: `TimeControl` tag, `Termination "time forfeit"`
- The game-over dialog now waits for another open dialog to close, instead of not showing
- Service worker cache `offline-chess-v2`
- Tests: rules 29, bot 16, browser 53 (Chromium 29, Firefox 24). See [[Testing]]

## 2026-11-30 · Published on GitHub Pages
- First commit `3f2c5eb`, pushed to <https://github.com/Redrooster2508/offline-chess> (public) and served at <https://redrooster2508.github.io/offline-chess/>
- The service worker now deletes only its own old caches, since other Pages sites share the origin. See [[Offline and installing]]
- `.nojekyll`, so Pages serves the files as they are
- `tests/live.test.mjs` (`npm run test:live`) checks the published site, including reopening it with no network in Chromium and Firefox. See [[Testing]]

## 2026-11-30 · First version, 1.0.0
- Full rules, SAN/FEN/PGN. See [[Rules and notation]]
- Bot with six levels, opening book, hints. See [[Bot]]
- Board: drag or tap to move, legal-move dots, last-move and check highlights, promotion picker, move animation, arrows and circles, flip, coordinates
- Panel: status, move list with review, undo, hint, flip, resign, save/load
- Two players on one device, with optional board turning
- Settings: five board colours, light/dark/system, legal moves, coordinates, sounds
- Game kept across reloads; offline service worker; installable manifest and icons. See [[Offline and installing]]
- Tests: rules, bot and browser suites. See [[Testing]]
