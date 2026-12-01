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
- [ ] **Clocks on a real phone:** check that locking the screen or switching apps pauses the clock, and that the low-time beep plays. Pausing while hidden is a choice (see [[Decisions]]); it also lets a player stop the clock by switching away
- [ ] Only five clock settings. No custom time control, no increment for blitz, no delay
- [ ] No draw offers between two players, on the clock or off. Draws come only from the rules (stalemate, repetition, the 50-move rule, too little material, or a flag against too little material)
- [ ] With the clock under a second, the 100 ms tick and the browser's timer throttling can let a flag fall up to a tick late. A move made in that gap is still refused, since the clock is checked before every move

## Ideas
- Custom time controls (any minutes + increment), and a pause button for two players
- Premoves, useful in blitz
- Analysis mode: evaluation bar and the bot's best line while reviewing
- Bot that plays a chosen opening, or "teach me" explanations for hints
- Stalemate/draw offers between two local players
- Puzzles from saved games
