# Offline Chess

Chess in the browser that works with no internet connection. Play a built-in bot at six strengths, or a friend on the same device, with or without a clock: blitz at 2, 5 or 10 minutes, or a full tournament round of 90 minutes plus 30 seconds a move. It installs as an app on a computer or phone, keeps your game when you close it, and saves and loads games as PGN.

There are no accounts, servers, trackers or downloads beyond the app's own files. Everything, including the bot, runs on your device.

**Play it:** <https://redrooster2508.github.io/offline-chess/>. Open it once and it works offline from then on.

## Run it

**Quickest:** open `index.html` in a browser. Everything works, but it can't be installed as an app from a `file://` page.

**As an installable app:** serve the folder and open it once:

```sh
python3 -m http.server 8000      # or: npm run serve
```

Then open <http://localhost:8000>. After that first visit it works offline. To install it:
- **Chrome / Edge (computer):** the **Install** button in the top bar, or the install icon in the address bar.
- **Android (Chrome):** menu → *Add to Home screen* / *Install app*.
- **iPhone / iPad (Safari):** Share → *Add to Home Screen*.

A phone needs the app served over HTTPS (or from `localhost`) before it can install it, so on a phone use the link above. It's published with GitHub Pages straight from the `main` branch; any static host works, and there is no build step.

## Playing

- **New game:** choose *Computer* or *Friend on this device*. Against the computer, pick White, Black or Random and a strength from 1 to 6. Then pick a clock: *Off*, blitz at *2*, *5* or *10 min*, or *90+30*, a full tournament round.
- **Moving:** drag a piece, or tap it and then tap where it should go. Dots show the legal moves. A pawn reaching the last rank asks which piece it becomes.
- **Clocks:** each side's time shows beside its name, and only the side to move's clock runs. They start after White's first move. In the full round, 30 seconds are added after every move. Run out of time and you lose, unless your opponent has too little left to ever checkmate, which makes it a draw. The bot plays to its clock too. The clock pauses while the app is hidden or closed, and there are no takebacks in timed games.
- **Undo** takes back your last move (and the bot's reply) in games without a clock. **Hint** draws an arrow for a good move. **Flip** turns the board. **Resign** ends the game.
- **Reviewing:** click any move in the list, or use the arrows under it. Click the board to go back to the game.
- **Drawing on the board:** right-click a square to circle it, right-drag to draw an arrow, left-click to clear them.
- **Save** shows the game as PGN (copy or download) and the position as FEN. Paste or open a PGN or FEN there to load it. Against the computer, you play on as whoever is to move.
- **Settings:** board colours, light or dark mode, legal-move dots, coordinates, sounds, and turning the board after each move in two-player games.

| Key | Action |
| --- | --- |
| `←` / `→` | previous / next move |
| `Home` / `End` | start / current position |
| `F` | flip the board |
| `Esc` | cancel a selection or promotion |

### Bot levels

| Level | Name | How it plays |
| --- | --- | --- |
| 1 | Beginner | Judges moves only by the position right after them, so it leaves pieces hanging; 1 move in 4 is random |
| 2 | Casual | Looks at captures and recaptures, plays a random move now and then |
| 3 | Intermediate | Two moves deep with some randomness; knows some openings |
| 4 | Advanced | Four moves deep with a little randomness |
| 5 | Expert | Full search for about a second per move |
| 6 | Master | Full search for up to three seconds per move |

## Rules covered

All of them: castling (with its check rules), en passant, promotion to any piece, check, checkmate, stalemate, threefold repetition, the 50-move rule and insufficient material. Draws by repetition and the 50-move rule are applied automatically, without needing a claim. On the clock, running out of time loses, or draws if the other side couldn't checkmate by any series of legal moves.

## Files

| Path | What it is |
| --- | --- |
| `index.html`, `css/style.css` | The page |
| `js/chess.js` | Rules: board, legal moves, SAN, FEN, PGN |
| `js/engine.js` | The bot: evaluation, search, opening book; runs in a Web Worker |
| `js/pieces.js` | The piece set (SVGs drawn for this project) |
| `js/app.js` | Board, controls, dialogs, saving, sounds |
| `sw.js`, `manifest.webmanifest`, `icons/` | Offline use and installing |
| `tests/` | Rules, bot, browser and published-site tests |
| `.nojekyll` | Tells GitHub Pages to serve the files as they are |
| `tools/make-icons.mjs` | Renders the PNG icons from the SVGs |
| `vault/` | Project notes (Obsidian): design, decisions, testing, next steps |

## Tests

```sh
npm test                 # rules (perft against published counts) and bot tests, Node only
npm install              # once, for Playwright
npm run test:browser     # plays the app in Chromium and Firefox, screenshots in test-output/
npm run test:live        # checks the published site, including reopening it with no network
```

The browser tests use Playwright 1.47 and its own Chromium and Firefox.

## Changing the files

When you change any app file, bump `CACHE` in `sw.js`, or installed copies will keep the old files until they next refresh in the background.
