---
tags: [log]
---
# Changelog

Newest first. The narrative is in [[Log/2026-11-30]].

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
