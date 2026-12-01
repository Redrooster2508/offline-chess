---
tags: [pwa]
---
# Offline and installing

## Service worker (`sw.js`)
- On install it caches every app file under `CACHE` (`offline-chess-v2` since the clocks, 2026-12-01). On activate it deletes its own older caches (names starting `offline-chess-`) and takes over open pages. It leaves other caches alone, because other apps can share the origin: all of a user's GitHub Pages sites are on `<user>.github.io`.
- **Fetch:** served from the cache first. When there's a copy, it is also refreshed from the network in the background (stale-while-revalidate), so files update on a later visit even without a version bump.
- **Bump `CACHE` whenever files change**, so a new worker installs a complete fresh set. Otherwise old and new files can mix until each has been refreshed.
- Registered by `app.js` only on `http(s)`; service workers don't exist on `file://`.

## Manifest
`manifest.webmanifest`: standalone display, theme and background colours, and PNG icons at 192 and 512 plus a maskable 512 (with the knight inside the 80% safe zone), and the SVG. The install button appears only when the browser fires `beforeinstallprompt` (Chromium browsers). Safari and Firefox users install from their own menus.

## Icons
`icons/icon.svg` and `icons/maskable.svg` are the sources; `node tools/make-icons.mjs` renders the PNGs with Playwright's Chromium.

## Opened from disk
Double-clicking `index.html` works: the bot still runs in a worker (a Blob worker; see [[Architecture]]), and saving uses `localStorage`. There's no service worker and no install from `file://`. Some browsers keep `localStorage` per file for `file://` pages, or not at all.

## Checked
In Chromium, after one visit, the page reloads with the network off and the bot still plays. Opening from disk was checked in both Chromium and Firefox. See [[Testing]].
