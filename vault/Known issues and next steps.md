---
tags: [todo]
---
# Known issues and next steps

## Open
- [ ] **No licence file.** The repository is public, but until there is a licence nobody else may legally reuse the code
- [ ] **Try it on a real phone:** install it from <https://redrooster2508.github.io/offline-chess/>, then check touch dragging, the install flow, landscape, and opening it in flight mode. The tests used Chromium's phone emulation
- [ ] **Safari/WebKit untested.** Playwright's WebKit wasn't installed on this machine. Worth checking `<dialog>`, pointer capture and the Blob worker on an iPhone
- [ ] **Bot strength is described, not measured** against rated players; the level ladder was only checked bot against bot. See [[Bot]]
- [ ] The search can't be interrupted, so cancelling a long think replaces the worker and loses its transposition table
- [ ] Captured-piece icons compare against a full set, so a game loaded from a custom position shows many "captured" pieces
- [ ] Landscape phones get a small board (the layout keys off width and orientation)

## Ideas
- Clocks / time controls
- Premoves
- Analysis mode: evaluation bar and the bot's best line while reviewing
- Bot that plays a chosen opening, or "teach me" explanations for hints
- Stalemate/draw offers between two local players
- Puzzles from saved games
