# Mini Synth

A small piano keyboard for iPhone and desktop, with eight sounds synthesized
in the browser: <https://lawrenceleejr.github.io/PianoApp/>

On iPhone: open the link in Safari, then Share → Add to Home Screen.

On a computer: `A W S E D F T G Y H U J K O L P ; ' ]` play, `Z`/`X` shift the octave.

The keyboard has one to three rows, highest on top. Each row starts on a C.

## Files

- `site/` is what GitHub Pages serves; there is no build step.
- `site/js/instruments.js` defines every sound. Tune them here.
- `site/js/synth.js` turns a definition into Web Audio nodes; also voice cap and limiter.
- `site/js/audio.js` starts and revives audio on iOS.
- `site/js/app.js` is the keyboard and controls.

Pushing to `main` deploys.

## Tools

These need Node and Playwright (`npm i playwright && npx playwright install chromium`).

- `node tools/calibrate.mjs --write` rematches loudness. Run it after changing a sound.
- `node tools/test.mjs` runs the end-to-end checks.
- `node tools/icons.mjs` re-renders the PNG icons from `icon.svg`.
